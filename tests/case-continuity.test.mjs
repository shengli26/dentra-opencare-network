import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { App } from "../apps/dentra-navigator/script.js";
import { localAction, nearbySlots } from "../apps/dentra-navigator/access-options.js";
import { assessQuickRoute } from "../apps/dentra-navigator/quick-route.js";
import { assessTriage } from "../packages/clinical-rules/index.js";

const { peers } = JSON.parse(await readFile(new URL("../apps/dentra-navigator/agent-directory.json", import.meta.url)));
function setup() {
  const app = new App(null);
  app.peers = peers.map(p => ({ ...p, trust: app.assessPeerTrust(p) }));
  return app;
}
const braces = { symptoms: "I want braces", duration: "days", ageGroup: "adult" };
function act(app, name, value) {
  assert.ok(localAction(app, name, value, app.caseEpoch), name);
}

test("reviewing the same text or chat assessment keeps the waitlist, preference and grants", () => {
  const app = setup();
  app.applyAssessment(braces);
  act(app, "waitlist");
  act(app, "join", "pm");
  const entry = structuredClone(app.waitlist);
  app.selectPeer(peers[0].id);
  app.setPermission({peerId:peers[0].id,scope:"once",fields:["department"]});
  const before = app.getState();
  app.applyAssessment({ ...braces });
  app.applyChatAssessment({ ...braces });
  assert.deepEqual(app.waitlist, entry);
  assert.deepEqual(app.getState(), before);
  assert.doesNotMatch(JSON.stringify(before), /WL-|I want braces|quickSummary/);
  app.applyAssessment({ ...braces, symptoms: "Braces adjustment" });
  assert.equal(app.triage.department, "orthodontics");
  assert.equal(app.waitlist, null);
  assert.equal(app.permissions.size, 0);
});

test("repeated quick checks preserve the exact wider-search hold, edits clear it", () => {
  const app = setup();
  const ids = ["braces", "painless", "clear"];
  app.applyQuickAssessment(ids, "zh");
  act(app, "nearby");
  act(app, "extend");
  const later = nearbySlots("orthodontics", true)[1];
  act(app, "hold", later.dateTime);
  const epoch = app.caseEpoch;
  app.applyQuickAssessment([...ids].reverse(), "en");
  assert.deepEqual(app.localSearch.hold, later);
  assert.equal(app.caseEpoch, epoch);
  assert.equal(app.localSearch.wide, true);
  app.applyQuickAssessment([...ids, "weeks"], "en");
  assert.deepEqual(app.localSearch, {});
  assert.ok(app.caseEpoch > epoch);
});

test("repeat preserves receipt, schedules and pending requests, age, duration or temperature changes reset them", () => {
  for (const change of [{ageGroup:"child"}, {duration:"weeks"}, {temperatureC:38.4}]) {
    const app = setup();
    app.applyAssessment(braces);
    const pending = app.lookup = new AbortController();
    app.schedules.set(peers[0].id, []);
    app.receipt = "demo";
    app.applyAssessment(braces);
    assert.equal(app.receipt, "demo");
    assert.equal(pending.signal.aborted, false);
    assert.equal(app.schedules.size, 1);
    app.applyAssessment({...braces,...change});
    assert.equal(app.receipt, null);
    assert.equal(pending.signal.aborted, true);
    assert.equal(app.schedules.size, 0);
  }
});

test("an ambiguous warning suspends all scheduling and only the current case can answer", () => {
  const app = setup();
  const ambiguous = { ...braces, symptoms: "I had trouble swallowing yesterday. I want braces." };
  app.applyAssessment(ambiguous);
  assert.equal(app.triage.needsClarification, true);
  assert.equal(app.paused, true);
  const old = app.caseEpoch;
  assert.equal(localAction(app,"waitlist",null,old), false);
  app.confirmWarning("no",old);
  assert.equal(app.paused,false);
  act(app,"waitlist"); act(app,"join","any");
  app.applyAssessment(ambiguous);
  assert.ok(app.waitlist);
  app.applyChatAssessment({ ...braces, symptoms:"I can't swallow" });
  app.confirmWarning("no",old);
  assert.equal(app.triage.urgency, "emergency");
  assert.equal(app.waitlist,null);
  app.applyQuickAssessment(["child","painless","unsure"]);
  app.confirmWarning("yes",app.caseEpoch);
  assert.equal(app.triage.urgency,"emergency");
});

test("uncertainty stays paused, and resolving ambiguity cannot override a separate risk", () => {
  const app = setup();
  app.applyQuickAssessment(["braces","painless","unsure"]);
  app.confirmWarning("unsure",app.caseEpoch);
  assert.equal(app.paused,true);
  app.applyAssessment({symptoms:"I had trouble breathing yesterday and now have severe toothache"});
  app.confirmWarning("no",app.caseEpoch);
  assert.equal(app.triage.urgency,"urgent");
  app.applyAssessment({symptoms:"No fever but I can't breathe."});
  app.confirmWarning("no",app.caseEpoch);
  assert.equal(app.triage.urgency,"emergency");
});

test("three questions and text entry agree on common signals and urgency", () => {
  for (const [symptoms, ids, extra] of [
    ["I have trouble breathing", ["single","painless","airway"]],
    ["牙疼，出血怎么也止不住", ["single","cold","bleeding"]],
    ["口腔溃疡", ["patch","weeks","painless","clear"], {duration:"weeks"}],
    ["Toothache", ["child","cold","clear"], {ageGroup:"child"}],
    ["牙疼，发烧", ["single","cold","fever"]],
    ["牙疼，没有吞咽困难", ["single","cold","clear"]],
    ["My mouth is bleeding heavily and the bleeding will not stop", ["gums","painless","bleeding"]],
  ]) {
    const text = assessTriage({symptoms,...extra});
    const quick = assessQuickRoute(ids);
    assert.equal(text.urgency, quick.urgency, symptoms);
    assert.equal(text.department, quick.department, symptoms);
  }
});

test("a numeric chat temperature and the corresponding form value share one waitlist", () => {
  const app = setup();
  app.applyChatAssessment({ ...braces, temperatureC: 36.5 });
  act(app, "waitlist");
  act(app, "join", "am");
  const entry = structuredClone(app.waitlist);
  assert.ok(entry);
  app.applyAssessment({ ...braces, temperatureC: "36.5" });
  assert.deepEqual(app.waitlist, entry);
});

test("a warning confirmation is single-use and survives reviewing choices in another language", () => {
  const app = setup();
  const ids = ["braces", "painless", "unsure"];
  app.applyQuickAssessment(ids, "en");
  const epoch = app.caseEpoch;
  assert.equal(app.confirmWarning("yes", epoch).urgency, "emergency");
  assert.equal(app.confirmWarning("no", app.caseEpoch).ok, false);
  app.applyQuickAssessment(ids, "zh");
  assert.equal(app.paused, true);
  assert.equal(app.triage.urgency, "emergency");
  assert.equal(app.triage.needsClarification, false);
});
