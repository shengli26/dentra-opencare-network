import assert from "node:assert/strict";
import test from "node:test";
import { compareScenario } from "../apps/dentra-navigator/demo-inspector.js";
import { assessTriage, CLINICAL_RULE_VERSION } from "../packages/clinical-rules/index.js";

test("the judge comparison replays the published rules on synthetic reports", () => {
  const profiles = [
    ["baseline", "routine", "endodontics"],
    ["fever", "urgent", "endodontics"],
    ["swallowing", "emergency", "emergency"],
    ["denied", "routine", "endodontics"],
    ["unclear", "urgent", "endodontics"],
    ["braces", "routine", "orthodontics"],
  ];
  for (const [id, urgency, department] of profiles) {
    const { baseline, reference, change, result, canHandoff } = compareScenario(id);
    const symptoms = [reference, change].filter(Boolean).join(" ");
    assert.deepEqual(result, assessTriage({ symptoms, ageGroup: "adult", duration: "days" }));
    assert.equal(result.ruleVersion, CLINICAL_RULE_VERSION);
    assert.equal(baseline.urgency, "routine");
    assert.equal(result.urgency, urgency, id);
    assert.equal(result.department, department, id);
    assert.equal(result.needsClarification, id === "unclear");
    assert.equal(canHandoff, id === "braces");
  }
  assert.deepEqual(compareScenario("swallowing").result.redFlags, ["airway_or_swallowing"]);
  assert.deepEqual(compareScenario("denied").result.redFlags, []);
});

test("only the unclear sample accepts a follow-up and no answer can open its waitlist", () => {
  for (const [answer, urgency] of [["yes", "emergency"], ["no", "routine"], ["unsure", "urgent"]]) {
    const { result, canHandoff } = compareScenario("unclear", answer);
    assert.equal(result.urgency, urgency);
    assert.equal(result.needsClarification, false);
    assert.equal(canHandoff, false);
  }
  assert.deepEqual(compareScenario("unclear", "yes").result.redFlags, ["current_warning_confirmed"]);
  assert.throws(() => compareScenario("swallowing", "no"), RangeError);
  assert.throws(() => compareScenario("unclear", "other"), RangeError);
  assert.throws(() => compareScenario("free-form input"), RangeError);
});
