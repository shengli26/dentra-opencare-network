import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { App } from "../apps/dentra-navigator/script.js";
import { App as Aiya } from "../apps/aiya-dental-clinic/script.js";
import { App as Harbor } from "../apps/peer-b-readonly-clinic/script.js";
import { cleanSlots, knownClinic, publicSlots, requestBooking } from "../apps/dentra-navigator/clinic-lookup.js";

const { peers } = JSON.parse(await readFile(new URL("../apps/dentra-navigator/agent-directory.json", import.meta.url)));
const [aiya, harbor] = peers;
const example = () => new Aiya(null).searchSlots();

test("directory identity binds the exact origin, network and booking capability", () => {
  assert(peers.every(knownClinic));
  for (const change of [
    { origin: aiya.origin }, { networkName: aiya.networkName },
    { networkUrl: harbor.networkUrl + "/other" }, { writeEnabled: true },
  ]) {
    assert.equal(knownClinic({ ...harbor, ...change }), false);
  }
});

test("public schedule results are projected to four fields for local matching", () => {
  const source = example();
  source.slots[0].notes = "Unrelated text";
  const available = cleanSlots(source, aiya);
  assert.deepEqual(Object.keys(available[0]).sort(), ["date", "department", "id", "time"]);
  const all = [...available, ...cleanSlots(new Harbor().searchSlots(), harbor)];
  const app = new App(null);
  for (const [symptoms, count] of [["Wisdom tooth pain for two days", 4], ["最近几天刷牙时牙龈出血", 1]]) {
    const route = app.applyAssessment({ symptoms });
    assert.equal(all.filter(slot => slot.department === route.department).length, count);
  }
});

test("malformed slots and a reply from the wrong clinic fail closed", () => {
  assert.throws(() => cleanSlots(example(), harbor));
  for (const change of [{ status: "booked" }, { id: null }, { time: "26:30" }, { department: "<html>" }]) {
    const reply = example();
    Object.assign(reply.slots[0], change);
    assert.throws(() => cleanSlots(reply, aiya));
  }
});

test("unapproved origin, cancelled lookup and read-only booking stop before a connection", async () => {
  const signal = new AbortController().signal;
  await assert.rejects(publicSlots({ ...aiya, origin: harbor.origin }, signal), /Unapproved/);
  await assert.rejects(publicSlots(aiya, AbortSignal.abort()), { name: "AbortError" });
  await assert.rejects(requestBooking(harbor, {}, signal), /Unapproved/);
});

test("changing cases clears prior matches and grants and pauses scheduling for urgent routes", () => {
  const app = new App(null);
  app.peers = peers.map(peer => ({ ...peer, trust: app.assessPeerTrust(peer) }));
  app.selectPeer(aiya.id);
  app.setPermission({ peerId: aiya.id, fields: ["department"], scope: "session" });
  app.schedules.set(aiya.id, cleanSlots(example(), aiya));
  app.applyAssessment({ symptoms: "I have trouble swallowing" });
  assert.equal(app.paused, true);
  assert.equal(app.permissions.size, 0);
  assert.equal(app.schedules.size, 0);
  assert.equal(app.selectedPeerId, null);
  app.applyAssessment({ symptoms: "Severe toothache" });
  assert.equal(app.paused, true);
});
