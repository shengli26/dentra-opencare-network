import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { App } from "../apps/dentra-navigator/script.js";
import { App as Aiya } from "../apps/aiya-dental-clinic/script.js";
import { App as Harbor } from "../apps/peer-b-readonly-clinic/script.js";
import { registerActions } from "../apps/dentra-navigator/site-actions.js";
import { AssistantMount } from "../apps/dentra-navigator/site.js";
import { Engine } from "../apps/dentra-navigator/runtime/engine.js";

const { peers } = JSON.parse(await readFile(new URL("../apps/dentra-navigator/agent-directory.json", import.meta.url)));
const scope = { base: "http://127.0.0.1:8080", network: "dentra_navigator" };
const profile = symptoms => ({ symptoms, duration: "hours", ageGroup: "adult" });

function setup(t, symptoms) {
  const previous = App.page;
  const app = App.page = new App(null);
  t.after(() => { App.page = previous; });
  app.peers = peers.map(peer => ({ ...peer, trust: app.assessPeerTrust(peer) }));
  app.applyAssessment(profile(symptoms));
  app.selectPeer(peers[0].id);
  app.setPermission({ peerId: peers[0].id, scope: "session", fields: ["department"] });
  app.schedules.set(peers[0].id, new Aiya(null).searchSlots().slots);
  app.schedules.set(peers[1].id, new Harbor(null).searchSlots().slots);

  const engine = new Engine();
  app.runtimeGrants = engine.consent;
  engine.onConsent = AssistantMount.consent;
  const registry = engine.actions;
  const refs = new Map();
  registerActions({ register: action => refs.set(action.name, registry.register(scope, action)) });
  async function run(name, args = {}) {
    const plan = registry.prepare({ kind: "action", action: refs.get(name), arguments: args });
    const [receipt] = await registry.execute(plan, async () => true, crypto.randomUUID());
    assert.equal(receipt.status, "succeeded", receipt.error);
    return receipt.result;
  }
  const consent = peer => engine.requestConsent({ peerOrigin: new URL(peer.origin).host });
  return { app, run, consent, action: registry.entries.get(refs.get("assess_symptoms")) };
}

function stubCard(t, answer) {
  const previous = AssistantMount.defaultConsent;
  t.after(() => { AssistantMount.defaultConsent = previous; });
  t.mock.method(AssistantMount, "focusConsentCard", () => {});
  t.mock.method(AssistantMount, "keepFocusInChat", () => {});
  AssistantMount.defaultConsent = t.mock.fn(answer);
  return AssistantMount.defaultConsent.mock;
}

test("chat routing pauses an existing guided case and cancels a pending lookup", async t => {
  const { app, run, action, consent } = setup(t, "Wisdom tooth pain");
  const card = stubCard(t, () => "always");
  assert.equal(await consent(peers[0]), "allow");
  assert.equal(action.effect, "write");
  assert.equal(action.availability, "local-only");
  assert.equal(app.triage.urgency, "routine");
  assert.equal(app.permissions.size, 1);
  assert.equal([...app.schedules.values()].flat().filter(s => s.department === app.triage.department).length, 4);
  const pending = app.lookup = new AbortController();
  const result = await run("assess_symptoms", profile("I have trouble swallowing"));
  const state = await run("get_care_state");
  assert.equal(result.urgency, "emergency");
  assert.equal(state.triage.urgency, result.urgency);
  assert.equal(app.paused, true);
  assert.equal(pending.signal.aborted, true);
  assert.equal(app.schedules.size, 0);
  assert.equal(state.selectedPeerId, null);
  assert.deepEqual(state.permissions, []);
  assert.equal((await run("select_peer", { peerId: peers[0].id })).ok, false);
  assert.equal(await consent(peers[0]), "decline");
  assert.equal(card.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(state), /I have trouble swallowing/i);
});

test("chat switches a no-match case to a new routine case without retaining a waitlist or grants", async t => {
  const { app, run } = setup(t, "I want braces");
  assert.equal(app.triage.department, "orthodontics");
  app.waitlist = { department: app.triage.department };
  const result = await run("assess_symptoms", profile("Wisdom tooth pain"));
  assert.equal(result.department, "oral_surgery");
  assert.equal(app.triage.department, result.department);
  assert.equal(app.waitlist, null);
  assert.equal(app.schedules.size, 0);
  assert.equal(app.permissions.size, 0);
  assert.equal(app.paused, false);
});

test("an urgent chat assessment clears the previous receipt and invalid input cannot resume scheduling", async t => {
  const { app, run } = setup(t, "Wisdom tooth pain");
  app.receipt = "AIYA-DEMO-001";
  const result = await run("assess_symptoms", profile("Severe toothache"));
  assert.equal(result.urgency, "urgent");
  assert.equal(app.receipt, null);
  assert.equal(app.paused, true);
  const incomplete = await run("assess_symptoms", { symptoms: "Toothache" });
  assert.equal(incomplete.ok, false);
  assert.match(incomplete.reason, /age group and duration/);
  assert.equal((await run("assess_symptoms", profile("  "))).ok, false);
  assert.equal(app.paused, true);
});

test("denial and revocation invalidate the right chat consent without blocking other clinics", async t => {
  const { run, consent } = setup(t, "Wisdom tooth pain");
  const [aiya, harbor] = peers;
  const card = stubCard(t, () => "always");
  assert.equal(await consent(aiya), "allow");
  assert.equal((await run("set_peer_permission", { peerId: aiya.id, scope: "denied", fields: [] })).ok, true);
  assert.equal(await consent(aiya), "decline");
  assert.equal(await consent(harbor), "allow");
  assert.equal(card.callCount(), 2);
  assert.equal((await run("set_peer_permission", { peerId: aiya.id, scope: "session", fields: ["department"] })).ok, true);
  assert.equal(await consent(aiya), "allow");
  assert.equal((await run("revoke_peer_permission", { peerId: aiya.id })).ok, true);
  assert.equal(await consent(aiya), "allow");
  assert.equal(card.callCount(), 4);
  assert.equal(await consent(harbor), "allow");
  assert.equal(card.callCount(), 4);
});

test("a pending chat consent cannot carry over to a different routine case", async t => {
  const { app, consent } = setup(t, "Wisdom tooth pain");
  const card = stubCard(t, async () => {
    app.applyAssessment(profile("I want braces"));
    return "always";
  });
  assert.equal(await consent(peers[0]), "decline");
  assert.equal(app.runtimeGrants.size, 0);
  app.beginEdit();
  assert.equal(await consent(peers[0]), "decline");
  assert.equal(card.callCount(), 1);
});

test("the chat tool checks danger before collecting age and duration", async t => {
  const { app, run } = setup(t, "I want braces");
  const result = await run("assess_symptoms", { symptoms: "I have trouble breathing" });
  assert.equal(result.urgency, "emergency");
  assert.equal(app.paused, true);
  assert.equal(app.permissions.size, 0);
  assert.equal(app.schedules.size, 0);
});
