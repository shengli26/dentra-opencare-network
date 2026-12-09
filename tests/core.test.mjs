import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

import { assessTriage } from "../packages/clinical-rules/index.js";
import { App as DentraApp } from "../apps/dentra-navigator/script.js";
import { App as AiyaApp } from "../apps/aiya-dental-clinic/script.js";
import { App as PeerBApp } from "../apps/peer-b-readonly-clinic/script.js";

const ROOT = new URL("../", import.meta.url);

async function json(relative) {
  return JSON.parse(await readFile(new URL(relative, ROOT), "utf8"));
}

test("clinical rules block an airway emergency", () => {
  const result = assessTriage({
    symptoms: "My face is swelling and I have trouble swallowing",
    duration: "hours",
    ageGroup: "adult",
  });
  assert.equal(result.ok, true);
  assert.equal(result.urgency, "emergency");
  assert.equal(result.department, "emergency");
  assert.ok(result.redFlags.includes("airway_or_swallowing"));
});

test("clinical rules route wisdom-tooth pain without diagnosing", () => {
  const result = assessTriage({
    symptoms: "Wisdom tooth pain for two days",
    duration: "days",
    ageGroup: "adult",
  });
  assert.equal(result.ok, true);
  assert.equal(result.department, "oral_surgery");
  assert.equal(result.urgency, "routine");
  assert.match(result.disclaimer, /not a diagnosis/i);
});

test("clinical acceptance matrix covers all 28 PRD scenarios", async (t) => {
  const cases = await json("tests/clinical-cases.json");
  assert.equal(cases.length, 28);
  assert.equal(new Set(cases.map((scenario) => scenario.id)).size, 28);

  for (const scenario of cases) {
    await t.test(`${scenario.id} ${scenario.name}`, () => {
      const result = assessTriage(scenario.input);
      for (const [key, expected] of Object.entries(scenario.expect)) {
        if (key === "redFlag") {
          assert.ok(result.redFlags.includes(expected));
        } else {
          assert.equal(result[key], expected);
        }
      }
      if (result.ok) assert.match(result.disclaimer, /not a diagnosis/i);
    });
  }
});

test("DENTRA selection and permission are separate and revocable", async () => {
  const app = new DentraApp(null);
  const directory = await json("apps/dentra-navigator/agent-directory.json");
  app.peers = directory.peers.map((peer) => ({ ...peer, trust: app.assessPeerTrust(peer) }));

  assert.equal(app.setPermission({ peerId: "aiya-dental-clinic", scope: "once", fields: ["department"] }).ok, false);
  assert.equal(app.selectPeer("aiya-dental-clinic").ok, true);
  const grant = app.setPermission({
    peerId: "aiya-dental-clinic",
    scope: "once",
    fields: ["department", "urgency", "not-allowed"],
  });
  assert.equal(grant.ok, true);
  assert.deepEqual(grant.grant.fields, ["department", "urgency"]);
  const versionAfterGrant = app.getState().version;
  const provenanceAfterGrant = app.getState().provenance.length;
  const repeated = app.setPermission({
    peerId: "aiya-dental-clinic",
    scope: "once",
    fields: ["urgency", "department"],
  });
  assert.equal(repeated.ok, true);
  assert.equal(repeated.unchanged, true);
  assert.equal(app.getState().version, versionAfterGrant);
  assert.equal(app.getState().provenance.length, provenanceAfterGrant);
  assert.equal(app.revokePermission("aiya-dental-clinic").ok, true);
  assert.equal(app.getState().permissions.length, 0);
});

test("Aiya search is read-only and appointment receipt excludes identity", () => {
  const app = new AiyaApp(null);
  const before = app.getState();
  const search = app.searchSlots({ department: "oral_surgery", date: "2027-01-09" });
  assert.equal(search.slots.length, 2);
  assert.deepEqual(app.getState(), before);

  const created = app.createAppointment({
    slotId: search.slots[0].id,
    patientName: "Test Visitor",
    phone: "+86 138 0000 0000",
  });
  assert.equal(created.ok, true);
  assert.equal(created.status, "confirmed");
  const receipt = app.publicAppointmentReceipt(created);
  assert.equal("patientName" in receipt, false);
  assert.equal("phone" in receipt, false);
  assert.equal(receipt.slot.status, "booked");
});

test("Peer B has the same read shape and no write method", () => {
  const app = new PeerBApp(null);
  const result = app.searchSlots({ department: "oral_surgery", date: "2027-01-09" });
  assert.equal(result.ok, true);
  assert.equal(result.slots.length, 1);
  assert.equal(result.clinic.writeEnabled, false);
  assert.equal(typeof app.createAppointment, "undefined");
});

test("directory entries match peer manifests and use distinct origins", async () => {
  const directory = await json("apps/dentra-navigator/agent-directory.json");
  const aiyaManifest = await json("apps/aiya-dental-clinic/agent-manifest.json");
  const peerManifest = await json("apps/peer-b-readonly-clinic/agent-manifest.json");
  const byId = Object.fromEntries(directory.peers.map((peer) => [peer.id, peer]));

  assert.equal(byId["aiya-dental-clinic"].networkName, aiyaManifest.networks[0].name);
  assert.equal(byId["peer-b-readonly-clinic"].networkName, peerManifest.networks[0].name);
  assert.notEqual(byId["aiya-dental-clinic"].origin, byId["peer-b-readonly-clinic"].origin);
  assert.equal(new Set(directory.peers.map((peer) => peer.origin)).size, 2);
});

test("deployment headers publish protocol files without blocking the bridge frame", async () => {
  const sites = [
    ["dentra-navigator", "dentra_navigator.network.json"],
    ["aiya-dental-clinic", "aiya_dental_clinic.network.json"],
    ["peer-b-readonly-clinic", "peer_b_readonly_clinic.network.json"],
  ];
  for (const [site, networkFile] of sites) {
    const headers = await readFile(new URL(`apps/${site}/_headers`, ROOT), "utf8");
    for (const file of ["agent-manifest.json", networkFile, "links.json", "agent-mcp.json"]) {
      assert.match(headers, new RegExp(`/${file.replaceAll(".", "\\.")}\\n\\s+Access-Control-Allow-Origin: \\*`));
    }
    assert.match(headers, /\/runtime\/sandbox-worker\.js[\s\S]+Content-Security-Policy:/);
    assert.doesNotMatch(headers, /X-Frame-Options|frame-ancestors/i);
  }
});

test("generated networks have valid front agents and no placeholder text", async () => {
  const sites = [
    ["apps/dentra-navigator/dentra_navigator.network.json", "dentra_navigator"],
    ["apps/aiya-dental-clinic/aiya_dental_clinic.network.json", "aiya_dental_clinic"],
    ["apps/peer-b-readonly-clinic/peer_b_readonly_clinic.network.json", "peer_b_readonly_clinic"],
  ];
  for (const [path, front] of sites) {
    const network = await json(path);
    assert.ok(network.tools.some((tool) => tool.name === front));
    assert.doesNotMatch(JSON.stringify(network), /TODO|<network_name>|<front_agent_name>/);
  }
});

test("each site keeps the official runtime copy unchanged", async () => {
  const canonical = await readFile(new URL("tools/runtime/runner.js", ROOT));
  const expected = createHash("sha256").update(canonical).digest("hex");
  for (const site of ["dentra-navigator", "aiya-dental-clinic", "peer-b-readonly-clinic"]) {
    const copy = await readFile(new URL(`apps/${site}/runtime/runner.js`, ROOT));
    assert.equal(createHash("sha256").update(copy).digest("hex"), expected);
  }
});

test("public source files contain no unresolved TODO markers", async () => {
  const roots = [
    "apps/dentra-navigator",
    "apps/aiya-dental-clinic",
    "apps/peer-b-readonly-clinic",
  ];
  const allowedGenerated = new Set(["network.json", "agent-mcp.json"]);
  for (const root of roots) {
    const directory = new URL(`${root}/`, ROOT);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (!/\.(js|json|hocon|html|css)$/.test(entry.name)) continue;
      if ([...allowedGenerated].some((suffix) => entry.name.endsWith(suffix))) continue;
      const source = await readFile(new URL(entry.name, directory), "utf8");
      assert.doesNotMatch(source, /\bTODO\b/, `${join(root, entry.name)} has a TODO`);
    }
  }
});
