import test from "node:test";
import assert from "node:assert/strict";
import { App } from "../apps/dentra-navigator/script.js";
import { localAction, nearbySlots, saveDemoCopy } from "../apps/dentra-navigator/access-options.js";

const act = (app, action, value) => localAction(app, action, value, app.caseEpoch);
const save = app => saveDemoCopy(app, app.waitlist, app.caseEpoch);
function join(app, symptoms = "I want braces") {
  app.applyAssessment({ symptoms });
  assert.ok(act(app, "waitlist"));
  assert.ok(act(app, "join", "pm"));
  return app;
}
function mockServer(t, handler = () => {}) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const { action, department, preference } = JSON.parse(init.body);
    calls.push({ token: init.headers.Authorization, payload: JSON.parse(init.body) });
    await handler(action, calls.length);
    return Response.json({entry: {
      reference: "WL-0123ABCD", department: department ?? "orthodontics", preference: preference ?? "pm",
      status: action === "cancel" ? "cancelled" : "waiting", createdAt: 1800000000, slot: null,
    }});
  });
  return calls;
}

test("saving a copy requires a separate action and cannot expose the capability or patient text", async t => {
  const calls = mockServer(t);
  const app = join(new App(null), "Fictional private note. I want braces.");
  assert.equal(calls.length, 0);
  const initial = app.getState();
  assert.equal(await save(app), true);
  assert.equal(await save(app), false);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].payload, { action: "join", preference: "pm", department: "orthodontics" });
  assert.match(calls[0].token, /^Bearer [a-f0-9]{64}$/);
  assert.deepEqual(app.getState(), initial);
  assert.doesNotMatch(JSON.stringify(initial), /WL-|private note|preference/);
  assert.ok(!JSON.stringify(app).includes(calls[0].token.slice(7)));
  assert.ok(act(app, "leave"));
  assert.deepEqual(calls[1], { token: calls[0].token, payload: { action: "cancel" } });
});

test("an unconfirmed save retries the same entry and a hold cancels its copy", async t => {
  const calls = mockServer(t, (_, n) => { if (n === 1) throw Error("Timed out"); });
  const app = join(new App(null));
  const original = app.waitlist;
  assert.equal(await save(app), false);
  assert.equal(app.waitlist, original);
  assert.equal(await save(app), true);
  assert.deepEqual(calls[0], calls[1]);
  assert.ok(act(app, "nearby"));
  assert.ok(act(app, "hold", nearbySlots("orthodontics")[0].dateTime));
  assert.deepEqual(calls[2], { token: calls[0].token, payload: { action: "cancel" } });
  assert.equal(app.waitlist, null);
});

test("a safety stop takes effect immediately, then retires an in-flight save without touching the next case", async t => {
  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const calls = mockServer(t, async action => {
    if (action === "cancel") throw Error("Offline");
    started.resolve();
    await gate.promise;
  });
  const app = join(new App(null));
  const old = app.waitlist;
  const epoch = app.caseEpoch;
  const first = save(app);
  assert.equal(await save(app), false);
  await started.promise;
  app.applyAssessment({ symptoms: "I can't breathe" });
  assert.equal(app.paused, true);
  assert.equal(app.waitlist, null);
  assert.equal(await saveDemoCopy(app, old, epoch), false);
  join(app, "I want an implant");
  const current = app.waitlist;
  gate.resolve();
  assert.equal(await first, false);
  assert.equal(app.waitlist, current);
  assert.deepEqual(calls[1], { token: calls[0].token, payload: { action: "cancel" } });
  assert.equal(await save(app), true);
  assert.notEqual(calls[2].token, calls[0].token);
  assert.equal(calls[2].payload.department, "implant");
});

test("stale controls, ongoing lookups and unsupported specialties never save", async t => {
  const calls = mockServer(t);
  const app = join(new App(null));
  const { waitlist, caseEpoch } = app;
  assert.equal(await saveDemoCopy(app, waitlist, caseEpoch - 1), false);
  app.lookup = new AbortController();
  assert.equal(await save(app), false);
  join(app, "Toothache");
  assert.equal(await saveDemoCopy(app, waitlist, app.caseEpoch), false);
  assert.equal(await save(app), false);
  assert.equal(calls.length, 0);
});
