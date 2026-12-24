import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "../worker/waitlist.mjs";

const origin = "https://dentra-opencare-network.xsde2023.workers.dev";
const endpoint = "https://dentra-waitlist.xsde2023.workers.dev/api/demo-waitlist";
const token = "a".repeat(64);
const other = "b".repeat(64);
const join = { action: "join", preference: "pm" };

// Run the production SQL in SQLite. Defer preparation as D1 does, so a
// schema and its indexes can be created in the same transactional batch.
function setup(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  const DB = {
    prepare(query) {
      return {
        bind(...args) { this.args = args; return this; },
        run() { return { results: sql.prepare(query).all(...(this.args ?? [])) }; },
      };
    },
    async batch(queries) {
      sql.exec("BEGIN");
      try {
        const results = queries.map(q => q.run());
        sql.exec("COMMIT");
        return results;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
  async function send(input, key = token, options = {}) {
    const headers = { Origin: origin, "Content-Type": "application/json", Authorization: "Bearer " + key,
      ...options.headers };
    const method = options.method ?? "POST";
    const body = method === "POST" ? (typeof input === "string" ? input : JSON.stringify(input)) : undefined;
    return worker.fetch(new Request(options.url ?? endpoint, { method, body, headers }), options.env ?? { DB });
  }
  async function run(input, key, expected = 200) {
    const res = await send(typeof input === "string" ? { action: input } : input, key);
    const body = await res.json();
    assert.equal(res.status, expected, JSON.stringify(body));
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    if (expected === 200) assert.deepEqual(Object.keys(body), ["entry"]);
    return body.entry;
  }
  return { send, run, sql, DB };
}

test("only the Navigator can make browser requests, without cookies, listing or URL credentials", async t => {
  const { send } = setup(t);
  const preflight = await send(null, token, { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(preflight.headers.get("Access-Control-Allow-Credentials"), null);
  for (const method of ["POST", "OPTIONS"]) {
    assert.equal((await send(join, token, { method, headers: { Origin: origin + ".example" } })).status, 403);
  }
  assert.equal((await send(join, token, { url: endpoint + "?list=1" })).status, 403);
  assert.equal((await send(join, token, { method: "GET" })).status, 405);
  assert.equal((await send(join, "short")).status, 401);
  assert.equal((await send(join, token, { headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await send(join, token, { url: origin + "/api/demo-waitlist" })).status, 200);
  const asset = new Request(origin + "/demo");
  assert.equal((await worker.fetch(asset, {})).status, 404);
  assert.equal(await (await worker.fetch(asset, { ASSETS: { fetch: r => new Response(r.url) } })).text(), asset.url);
});

test("strict JSON input bounds, no free text or private error details", async t => {
  const { send, sql } = setup(t);
  for (const invalid of [
    "{", null, [], { action: "list" }, { action: "toString" }, { action: "join" },
    { ...join, department: "emergency" }, { ...join, preference: "12:00" },
    { ...join, symptoms: "private-example" }, { action: "read", reference: "private-example" },
    { action: "release", slot: "private-example" }, " ".repeat(129) + JSON.stringify(join),
  ]) {
    const res = await send(invalid);
    assert.equal(res.status, 400);
    assert.doesNotMatch(await res.text(), /private-example/);
  }
  assert.equal((await send(join, token, { headers: { "Content-Length": "129" } })).status, 400);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM sqlite_master").get().n, 0);
  const failed = await send(join, token, { env: { DB: { prepare() { throw Error("private-example"); } } } });
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: "storage_unavailable" });
});

test("isolated requests, retry-safe enrollment, staff matching and patient confirmation", async t => {
  const { run, sql } = setup(t);
  const saved = await run(join);
  assert.match(saved.reference, /^WL-[A-F0-9]{8}$/);
  assert.deepEqual(saved, { reference: saved.reference, department: "orthodontics", preference: "pm",
    status: "waiting", slot: null, createdAt: saved.createdAt });
  assert.ok(Number.isSafeInteger(saved.createdAt));
  assert.deepEqual(await run(join), saved);
  await run({ ...join, preference: "am" }, token, 409);
  await run({ ...join, department: "pediatric" }, token, 409);
  assert.equal(await run("read", other), null);
  await run("release", other, 409);
  await run("confirm", token, 409);
  const offered = { ...saved, status: "offered", slot: "2027-01-11 15:00" };
  assert.deepEqual(await run("release"), offered);
  assert.deepEqual(await run("release"), offered);
  const confirmed = { ...offered, status: "confirmed" };
  assert.deepEqual(await run("confirm"), confirmed);
  assert.deepEqual(await run("confirm"), confirmed);
  await run("cancel", token, 409);
  await run("release", token, 409);
  assert.deepEqual(await run("read"), confirmed);
  assert.equal(await run("reset"), null);
  assert.equal(await run("read"), null);
  await run(join, token, 409);
  const rows = sql.prepare("SELECT * FROM demo_waitlist").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, "confirmed");
  assert.equal(rows[0].retired, 1);
  assert.ok(!JSON.stringify(rows).includes(token));
});

test("four specialties, morning defaults, cancellation and reset clear pending slots", async t => {
  const { run, sql } = setup(t);
  const departments = ["pediatric", "prosthodontics", "implant", "orthodontics"];
  for (const [i, department] of departments.entries()) {
    const key = String(i).repeat(64);
    const joined = await run({ ...join, department, preference: i % 2 ? "am" : "any" }, key);
    assert.equal(joined.department, department);
    if (i !== 0) assert.equal((await run("release", key)).slot, "2027-01-11 10:00");
    if (i < 2) {
      assert.deepEqual(await run("cancel", key), { ...joined, status: "cancelled" });
      assert.equal((await run("cancel", key)).slot, null);
      await run("confirm", key, 409);
      await run("release", key, 409);
    }
    assert.equal(await run("reset", key), null);
    assert.equal(await run("read", key), null);
    await run("release", key, 409);
  }
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM demo_waitlist WHERE retired = 1 AND slot IS NULL AND status = 'cancelled'").get().n, 4);
});

test("30-day expiry blocks reads immediately, cleanup runs both on enrollment and schedule", async t => {
  const { run, sql, DB } = setup(t);
  let now = Date.UTC(2027, 0, 1);
  t.mock.method(Date, "now", () => now);
  const saved = await run(join);
  now += (30 * 86400 - 1) * 1000;
  assert.deepEqual(await run("read"), saved);
  now += 1000;
  assert.equal(await run("read"), null);
  await run("release", token, 409);
  const next = await run(join, other);
  const count = () => sql.prepare("SELECT COUNT(*) AS n FROM demo_waitlist").get().n;
  assert.equal(count(), 1);
  assert.deepEqual(await run("read", other), next);
  now += 30 * 86400 * 1000;
  await worker.scheduled({}, { DB });
  assert.equal(count(), 0);
});

test("the per-isolate burst guard limits enrollment before reads and resets next minute", async t => {
  const { send, run, sql } = setup(t);
  let now = Date.UTC(2027, 2, 1);
  t.mock.method(Date, "now", () => now);
  for (let i = 0; i < 60; i++) await run(join);
  assert.equal((await send(join, other)).status, 429);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM demo_waitlist").get().n, 1);
  assert.equal((await run("read")).status, "waiting");
  now += 60000;
  assert.equal((await run(join, other)).status, "waiting");
});
