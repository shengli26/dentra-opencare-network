// Standalone walkthrough only. No patient inputs, network requests or shared
// storage. The page retains its own capability separately from this one record.
const key = "dentra.synthetic.waitlist.record.v1";
const preferences = ["any", "am", "pm"];
const transitions = {
  release: { from: ["waiting"], to: "offered" },
  confirm: { from: ["offered"], to: "confirmed" },
  cancel: { from: ["waiting", "offered"], to: "cancelled" },
};
const validToken = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const slotFor = preference => "2027-01-11 " + (preference === "pm" ? "15:00" : "10:00");
let storage, record = null, retired = null;

function restore(raw) {
  if (!raw) return null;
  let saved;
  try { saved = JSON.parse(raw); } catch { return null; }
  const { token, entry } = saved ?? {};
  const { reference, department, preference, status, slot, createdAt } = entry ?? {};
  if (!validToken(token) || typeof reference !== "string" || !/^WL-[0-9A-F]{8}$/.test(reference) ||
      department !== "orthodontics" || !preferences.includes(preference) ||
      !["waiting", "offered", "confirmed", "cancelled"].includes(status) ||
      slot !== (["offered", "confirmed"].includes(status) ? slotFor(preference) : null) ||
      !Number.isSafeInteger(createdAt) || createdAt <= 0) return null;
  return { token, entry: { reference, department, preference, status, slot, createdAt } };
}

export function sessionAvailable() {
  if (storage === undefined) {
    try {
      storage = sessionStorage;
      record = restore(storage.getItem(key));
    } catch { storage = null; }
  }
  return Boolean(storage);
}

function save(next) {
  record = next;
  if (!storage) return;
  try {
    if (record) storage.setItem(key, JSON.stringify(record));
    else storage.removeItem(key);
  } catch {
    // A quota failure mid-flow should not leave an older offer on reload.
    try { storage.removeItem(key); } catch { /* Storage is blocked. */ }
    storage = null;
  }
}

export async function sessionRequest(token, action, options = {}) {
  if (!validToken(token) || typeof action !== "string" ||
      !(["read", "join", "reset"].includes(action) || Object.hasOwn(transitions, action))) {
    throw Error("Invalid demo command");
  }
  const { preference = "pm", department = "orthodontics", ...extra } = options;
  if (department !== "orthodontics" || !preferences.includes(preference) || Object.keys(extra).length) {
    throw Error("Invalid sample");
  }
  sessionAvailable();
  const current = record?.token === token ? record.entry : null;
  if (action === "read") return current && { ...current };
  if (action === "reset") {
    if (current) {
      retired = token;
      save(null);
    }
    return null;
  }
  if (action === "join") {
    if (current?.preference === preference) return { ...current };
    if (record || retired === token) throw Error("State changed");
    const reference = "WL-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    const entry = { reference, department, preference, status: "waiting", slot: null,
      createdAt: Math.floor(Date.now() / 1000) };
    save({ token, entry });
    return { ...entry };
  }
  const { from, to } = transitions[action];
  if (current?.status === to) return { ...current };
  if (!from.includes(current?.status)) throw Error("State changed");
  const entry = { ...current, status: to, slot: to === "cancelled" ? null : slotFor(current.preference) };
  save({ token, entry });
  return { ...entry };
}
