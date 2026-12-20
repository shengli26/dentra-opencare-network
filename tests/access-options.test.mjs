import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { App } from "../apps/dentra-navigator/script.js";
import { App as Aiya } from "../apps/aiya-dental-clinic/script.js";
import { App as Harbor } from "../apps/peer-b-readonly-clinic/script.js";
import { assessQuickRoute } from "../apps/dentra-navigator/quick-route.js";
import { clinicSummary, localAction, nearbySlots, searchState } from "../apps/dentra-navigator/access-options.js";

const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url)));
const { peers } = await read("../apps/dentra-navigator/agent-directory.json");
const cases = await read("./clinical-cases.json");
const clinics = [Aiya, Harbor];

function setup() {
  const app = new App(null);
  app.peers = peers.map(peer => ({ ...peer, trust: app.assessPeerTrust(peer) }));
  return app;
}
function loadSchedules(app) {
  for (const Clinic of clinics) app.schedules.set(Clinic.CLINIC.id, new Clinic(null).searchSlots().slots);
}
const act = (app, action, value) => localAction(app, action, value, app.caseEpoch);

test("published departments and fixed replay dates match the two independent clinic apps", () => {
  for (const Clinic of clinics) {
    const peer = peers.find(item => item.id === Clinic.CLINIC.id);
    assert.deepEqual(peer.departments, Clinic.CLINIC.departments);
    for (const slot of new Clinic(null).searchSlots().slots) {
      assert.ok(peer.departments.includes(slot.department));
      assert.match(slot.date, /^2027-01-(09|10|11)$/);
    }
  }
});

test("all 13 routine cases have a path, with six same-specialty fallbacks before and after both reads", () => {
  const app = setup();
  const fallback = [];
  const routine = cases.filter(c => c.expect.urgency === "routine");
  assert.equal(routine.length, 13);
  for (const c of routine) {
    const { department } = app.applyAssessment(c.input);
    const initial = searchState(app).kind;
    assert.equal(app.waitlist, null);
    assert.deepEqual(app.localSearch, {});
    assert.equal(app.schedules.size, 0);
    loadSchedules(app);
    const state = searchState(app);
    assert.equal(state.checked, 2);
    if (state.matches) {
      assert.equal(initial, "pending");
      assert.equal(state.kind, department === "oral_medicine" ? "readonly" : "available");
    } else {
      fallback.push(c.id);
      assert.equal(initial, "unlisted");
      assert.equal(state.kind, "unlisted");
      assert.ok(act(app, "waitlist"));
      assert.ok(act(app, "join", "pm"));
      assert.equal(app.waitlist.department, c.expect.department);
      assert.equal(app.waitlist.preference, "pm");
      assert.ok(act(app, "nearby"));
      const [first, later] = nearbySlots(department, true);
      assert.equal(first.department, c.expect.department);
      assert.ok(first.dateTime < "2027-01-12" && later.dateTime >= "2027-01-12" && later.dateTime < "2027-01-19");
      assert.equal(act(app, "hold", later.dateTime), false);
      assert.ok(act(app, "extend"));
      assert.ok(act(app, "hold", later.dateTime));
      assert.equal(app.localSearch.hold.department, c.expect.department);
      assert.equal(app.waitlist, null);
      assert.ok(act(app, "release"));
      assert.ok(!app.localSearch.hold);
    }
  }
  assert.deepEqual(fallback, ["C14", "C15", "C16", "C17", "C23", "C24"]);
});

test("pending, denied, errors, empty windows, unlisted departments and read-only slots stay distinct", () => {
  const app = setup();
  app.applyAssessment({ symptoms: "Bleeding gums" });
  const [aiya, harbor] = app.peers;
  assert.equal(searchState(app).kind, "pending");
  app.schedules.set(harbor.id, []);
  assert.equal(searchState(app).kind, "pending");
  assert.match(clinicSummary(app, harbor), /not listed/);
  app.selectPeer(aiya.id);
  app.setPermission({ peerId: aiya.id, scope: "denied" });
  assert.equal(searchState(app).kind, "unknown");
  app.revokePermission(aiya.id);
  app.schedules.set(aiya.id, { error: true });
  assert.equal(searchState(app).kind, "unknown");
  assert.equal(searchState(app).checked, 1);
  app.schedules.set(aiya.id, []);
  assert.equal(searchState(app).kind, "empty");
  assert.match(clinicSummary(app, aiya), /No openings/);
  loadSchedules(app);
  assert.equal(searchState(app).kind, "available");
  app.applyAssessment({ symptoms: "Oral ulcer" });
  loadSchedules(app);
  assert.equal(searchState(app).kind, "readonly");
  app.peers = [];
  assert.equal(searchState(app).kind, "directory");
});

test("waitlist is local, reversible and not included in chat state or activity details", () => {
  const app = setup();
  app.acceptResult(assessQuickRoute(["child", "heat", "seconds", "clear"], "zh"));
  assert.ok(act(app, "waitlist"));
  assert.equal(act(app, "join", "arbitrary string"), false);
  assert.ok(act(app, "join", "am"));
  const ref = app.waitlist.reference;
  assert.match(ref, /^WL-[A-F0-9]{8}$/);
  assert.equal(act(app, "join", "pm"), false);
  assert.equal(app.waitlist.reference, ref);
  assert.doesNotMatch(JSON.stringify(app.getState()), /WL-|preference|quickSummary|quickDisplay|遇热痛/);
  assert.equal(app.permissions.size, 0);
  assert.equal(app.schedules.size, 0);
  assert.ok(act(app, "leave"));
  assert.equal(app.waitlist, null);
  assert.equal(act(app, "leave"), false);
});

test("stale controls, pending lookups, holds, safety stops and receipts prevent duplicate actions", () => {
  const app = setup();
  app.applyAssessment({ symptoms: "Implant consultation" });
  const epoch = app.caseEpoch;
  app.lookup = new AbortController();
  assert.equal(act(app, "waitlist"), false);
  app.lookup = null;
  assert.ok(act(app, "nearby"));
  assert.equal(act(app, "hold", nearbySlots("pediatric")[0].dateTime), false);
  assert.ok(act(app, "hold", nearbySlots("implant")[0].dateTime));
  assert.equal(act(app, "waitlist"), false);
  app.beginEdit();
  assert.equal(app.localSearch.hold, undefined);
  assert.equal(act(app, "nearby"), false);
  app.applyAssessment({ symptoms: "Implant consultation" });
  assert.equal(localAction(app, "nearby", null, epoch), false);
  app.receipt = "demo";
  assert.equal(act(app, "waitlist"), false);
  for (const c of cases.filter(c => ["urgent", "emergency"].includes(c.expect.urgency))) {
    app.applyAssessment(c.input);
    assert.equal(searchState(app).kind, "paused");
    assert.equal(act(app, "waitlist"), false);
    assert.equal(act(app, "nearby"), false);
  }
});
