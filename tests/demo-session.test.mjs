import test from "node:test";
import assert from "node:assert/strict";

const token = "a".repeat(64);
const other = "b".repeat(64);
let instance = 0;
const reload = () => import("../apps/dentra-navigator/demo-session.js?tab=" + ++instance);

function tab(t, blocked = false) {
  const old = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() {
    if (blocked) throw Error("Storage disabled");
    return storage;
  } });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "sessionStorage", old);
    else delete globalThis.sessionStorage;
  });
  t.mock.method(globalThis, "fetch", () => assert.fail("Tab-only mode must not send requests"));
  return { values, storage };
}

test("no storage writes before join and only the fixed orthodontics sample is accepted", async t => {
  const { values } = tab(t);
  const { sessionRequest: run, sessionAvailable } = await reload();
  assert.equal(sessionAvailable(), true);
  assert.equal(await run(token, "read"), null);
  for (const action of ["list", "toString", "__proto__", ["join"]]) {
    await assert.rejects(run(token, action), /Invalid demo command/);
  }
  await assert.rejects(run("short", "join"), /Invalid demo command/);
  for (const options of [{ department: "pediatric" }, { preference: "night" }, { symptoms: "private" }]) {
    await assert.rejects(run(token, "join", options), /Invalid sample/);
  }
  for (const action of ["release", "confirm", "cancel"]) {
    await assert.rejects(run(token, action), /State changed/);
  }
  assert.equal(values.size, 0);
});

test("one tab record resumes after reload, retries are safe and confirmation is final", async t => {
  const { values } = tab(t);
  const { sessionRequest: run } = await reload();
  const saved = await run(token, "join");
  assert.match(saved.reference, /^WL-[0-9A-F]{8}$/);
  assert.ok(Number.isSafeInteger(saved.createdAt));
  assert.ok(Math.abs(saved.createdAt - Date.now() / 1000) < 2);
  assert.deepEqual(saved, { reference: saved.reference, department: "orthodontics", preference: "pm",
    status: "waiting", slot: null, createdAt: saved.createdAt });
  assert.equal(values.size, 1);
  assert.equal(values.has("dentra.synthetic.waitlist.v1"), false);
  assert.deepEqual(await run(token, "join"), saved);
  await assert.rejects(run(token, "join", { preference: "am" }), /State changed/);
  await assert.rejects(run(token, "confirm"), /State changed/);
  const offered = { ...saved, status: "offered", slot: "2027-01-11 15:00" };
  assert.deepEqual(await run(token, "release"), offered);
  const { sessionRequest: resumed } = await reload();
  assert.deepEqual(await resumed(token, "read"), offered);
  assert.deepEqual(await resumed(token, "release"), offered);
  const confirmed = { ...offered, status: "confirmed" };
  assert.deepEqual(await resumed(token, "confirm"), confirmed);
  assert.deepEqual(await resumed(token, "confirm"), confirmed);
  await assert.rejects(resumed(token, "cancel"), /State changed/);
  await assert.rejects(resumed(token, "release"), /State changed/);
  assert.equal(await resumed(token, "reset"), null);
  assert.equal(values.size, 0);
  assert.equal(await resumed(token, "read"), null);
  await assert.rejects(resumed(token, "join"), /State changed/);
  assert.equal((await resumed(other, "join")).status, "waiting");
});

test("other capabilities cannot read, reset, replace or mutate this tab's request", async t => {
  tab(t);
  const { sessionRequest: run } = await reload();
  const saved = await run(token, "join");
  assert.equal(await run(other, "read"), null);
  assert.equal(await run(other, "reset"), null);
  for (const action of ["join", "release", "confirm", "cancel"]) {
    await assert.rejects(run(other, action), /State changed/);
  }
  (await run(token, "read")).status = "confirmed";
  assert.deepEqual(await run(token, "read"), saved);
});

test("morning and flexible matching, cancellation before and after release", async t => {
  tab(t);
  const { sessionRequest: run } = await reload();
  for (const [i, preference] of ["any", "am", "pm"].entries()) {
    const id = String(i).repeat(64);
    const entry = await run(id, "join", { preference });
    if (i < 2) assert.equal((await run(id, "release")).slot, "2027-01-11 10:00");
    assert.deepEqual(await run(id, "cancel"), { ...entry, status: "cancelled", slot: null });
    assert.equal((await run(id, "cancel")).status, "cancelled");
    await assert.rejects(run(id, "confirm"), /State changed/);
    await assert.rejects(run(id, "release"), /State changed/);
    await run(id, "reset");
  }
});

test("malformed or inconsistent stored data cannot produce an appointment", async t => {
  const { values } = tab(t);
  await (await reload()).sessionRequest(token, "join");
  const [[key, raw]] = values;
  const { entry } = JSON.parse(raw);
  for (const invalid of ["{", "null", ...[{ status: "confirmed" }, { department: "implant" },
    { reference: "untrusted" }, { slot: "2027-01-11 10:00" }, { createdAt: "yesterday" }]
    .map(change => JSON.stringify({ token, entry: { ...entry, ...change } }))]) {
    values.set(key, invalid);
    const { sessionRequest: run } = await reload();
    assert.equal(await run(token, "read"), null);
    await assert.rejects(run(token, "release"), /State changed/);
  }
});

test("blocked storage uses page memory and cannot resume after reload", async t => {
  tab(t, true);
  const { sessionAvailable, sessionRequest: run } = await reload();
  assert.equal(sessionAvailable(), false);
  await run(token, "join");
  assert.equal((await run(token, "release")).status, "offered");
  assert.equal((await run(token, "confirm")).status, "confirmed");
  assert.equal(await (await reload()).sessionRequest(token, "read"), null);
  await run(token, "reset");
  assert.equal(await run(token, "read"), null);
});

test("a failed write keeps the current state in memory and clears a stale offer", async t => {
  const { values, storage } = tab(t);
  const { sessionAvailable, sessionRequest: run } = await reload();
  await run(token, "join");
  await run(token, "release");
  storage.setItem = () => { throw Error("Quota exceeded"); };
  const cancelled = await run(token, "cancel");
  assert.equal(sessionAvailable(), false);
  assert.equal(values.size, 0);
  assert.deepEqual(await run(token, "read"), cancelled);
  assert.equal(cancelled.status, "cancelled");
});
