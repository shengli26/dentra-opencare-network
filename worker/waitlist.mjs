// This isolated exercise accepts only four pre-defined demo departments. No
// patient input, clinic credentials, list endpoint or real appointment exists.
const NAVIGATOR = "https://dentra-opencare-network.xsde2023.workers.dev";
const API = "/api/demo-waitlist";
const RETENTION = 30 * 86400;
const departments = ["orthodontics", "pediatric", "prosthodontics", "implant"];
const slots = { am: "2027-01-11 10:00", pm: "2027-01-11 15:00" };
const headers = {
  "Access-Control-Allow-Origin": NAVIGATOR,
  "Cache-Control": "no-store",
  "Vary": "Origin",
  "X-Content-Type-Options": "nosniff",
};
const reply = (data, status = 200) => Response.json(data, { status, headers });
const fail = (status, error) => reply({ error }, status);

const ready = new WeakSet();
async function init(db) {
  if (ready.has(db)) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS demo_waitlist (
      session_hash TEXT PRIMARY KEY,
      reference TEXT NOT NULL,
      department TEXT NOT NULL CHECK (department IN ('orthodontics','pediatric','prosthodontics','implant')),
      preference TEXT NOT NULL CHECK (preference IN ('any','am','pm')),
      status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','offered','confirmed','cancelled')),
      slot TEXT, created_at INTEGER NOT NULL, retired INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID`),
    db.prepare("CREATE INDEX IF NOT EXISTS demo_waitlist_age ON demo_waitlist(created_at)"),
  ]);
  ready.add(db);
}

// The age cut-off applies even if no cron trigger is installed. Bounded
// cleanup on each enrollment also works with a standalone Worker.
function cleanup(db, cutoff) {
  return db.prepare(`DELETE FROM demo_waitlist WHERE session_hash IN (
    SELECT session_hash FROM demo_waitlist WHERE created_at <= ?1 ORDER BY created_at LIMIT 100
  )`).bind(cutoff);
}

async function digest(token) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

const transitions = {
  release: { from: ["waiting"], to: "offered" },
  confirm: { from: ["offered"], to: "confirmed" },
  cancel: { from: ["waiting", "offered"], to: "cancelled" },
};

async function execute(db, key, { action, preference, department = "orthodontics" }) {
  await init(db);
  const now = Math.floor(Date.now() / 1000);
  const cutoff = now - RETENTION;
  const where = "session_hash = ?1 AND created_at > ?2 AND retired = 0";
  const statements = [];
  if (action === "join") {
    const reference = "WL-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    statements.push(cleanup(db, cutoff), db.prepare(`
      INSERT INTO demo_waitlist(session_hash,reference,department,preference,created_at)
      VALUES (?1,?2,?3,?4,?5) ON CONFLICT(session_hash) DO NOTHING
    `).bind(key, reference, department, preference, now));
  } else if (action === "reset") {
    // Retire the token so delayed commands cannot affect a new enrollment.
    // Preserve the synthetic outcome until its scheduled expiry.
    await db.prepare(`UPDATE demo_waitlist SET retired = 1,
      slot = CASE WHEN status = 'confirmed' THEN slot ELSE NULL END,
      status = CASE WHEN status = 'confirmed' THEN status ELSE 'cancelled' END
      WHERE ${where}`).bind(key, cutoff).run();
    return reply({ entry: null });
  } else if (action !== "read") {
    const { from, to } = transitions[action];
    const assign = action === "release"
      ? ", slot = CASE WHEN preference = 'pm' THEN ?6 ELSE ?7 END"
      : action === "cancel" ? ", slot = NULL" : "";
    statements.push(db.prepare(`UPDATE demo_waitlist SET status = ?3 ${assign}
      WHERE ${where} AND status IN (?4,?5)`).bind(
      key, cutoff, to, from[0], from[1] ?? from[0], ...(action === "release" ? [slots.pm, slots.am] : [])));
  }
  // D1 batch executes the conditional write and its read in one transaction.
  // Retries can observe a completed transition but never advance it twice.
  statements.push(db.prepare(`SELECT reference, department, preference, status, slot, created_at AS createdAt
    FROM demo_waitlist WHERE ${where}`).bind(key, cutoff));
  const entry = (await db.batch(statements)).at(-1).results[0] ?? null;
  if (action === "read") return reply({ entry });
  const valid = action === "join"
    ? entry?.department === department && entry.preference === preference
    : entry?.status === transitions[action].to;
  return valid ? reply({ entry }) : fail(409, "invalid_transition");
}

// Bound both fixed-length and streamed bodies before parsing. Never echo a
// rejected field, a bearer, a database error or any request contents.
async function command(request) {
  if (!request.body || Number(request.headers.get("Content-Length")) > 128) return null;
  const data = new Uint8Array(128);
  const reader = request.body.getReader();
  let used = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (used + value.length > data.length) {
      await reader.cancel();
      return null;
    }
    data.set(value, used);
    used += value.length;
  }
  const input = JSON.parse(new TextDecoder().decode(data.subarray(0, used)));
  if (typeof input?.action !== "string") return null;
  const count = Object.keys(input).length;
  if (input.action === "join") {
    if (!["any", "am", "pm"].includes(input.preference)) return null;
    if (Object.hasOwn(input, "department")) return count === 3 && departments.includes(input.department) ? input : null;
    return count === 2 ? input : null;
  }
  return count === 1 && (["read", "reset"].includes(input.action) || Object.hasOwn(transitions, input.action))
    ? input : null;
}

// A soft per-isolate burst guard, not a global quota. No IP addresses or
// session identifiers are retained by this counter.
let minute = 0, requests = 0, joins = 0;
function tooBusy(action) {
  const current = Math.floor(Date.now() / 60000);
  if (current !== minute) { minute = current; requests = joins = 0; }
  return ++requests > 360 || (action === "join" && ++joins > 60);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== API) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response(null, { status: 404 });
    }
    if (url.search || request.headers.get("Origin") !== NAVIGATOR) {
      return new Response(null, { status: 403, headers: { "Cache-Control": "no-store", Vary: "Origin" } });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: {
        ...headers, "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Max-Age": "600",
      } });
    }
    if (request.method !== "POST") return fail(405, "post_only");
    const bearer = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("Authorization"));
    if (!bearer) return fail(401, "missing_session");
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("Content-Type"))) {
      return fail(415, "json_only");
    }
    const input = await command(request).catch(() => null);
    if (!input) return fail(400, "invalid_command");
    if (tooBusy(input.action)) return fail(429, "busy");
    try {
      return await execute(env.DB, await digest(bearer[1]), input);
    } catch {
      return fail(503, "storage_unavailable");
    }
  },

  async scheduled(_event, env) {
    await init(env.DB);
    await cleanup(env.DB, Math.floor(Date.now() / 1000) - RETENTION).run();
  },
};
