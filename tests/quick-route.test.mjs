import test from "node:test";
import assert from "node:assert/strict";
import { assessQuickRoute, toggleQuickChoice } from "../apps/dentra-navigator/quick-route.js";

test("three answers cover all eight non-emergency departments, including unsupported specialties", () => {
  for (const [location, department] of Object.entries({
    child: "pediatric", braces: "orthodontics", replacement: "prosthodontics", implant: "implant",
    gums: "periodontics", wisdom: "oral_surgery", spot: "endodontics", patch: "oral_medicine",
  })) {
    const english = assessQuickRoute([location, "painless", "clear"]);
    const chinese = assessQuickRoute([location, "painless", "clear"], "zh");
    assert.equal(english.department, department);
    assert.equal(english.urgency, "routine");
    assert.equal(chinese.department, department);
    assert.equal(chinese.departmentLabel, english.departmentLabel);
    assert.equal(chinese.quickDisplay.urgency, "常规");
    assert.match(chinese.quickSummary, /没有疼痛/);
    assert.equal(english.quickDisplay, undefined);
  }
  for (const partial of [["braces", "clear"], ["single", "cold"], ["cold", "clear"]]) {
    assert.equal(assessQuickRoute(partial).ok, false);
  }
  const checkup = assessQuickRoute(["checkup", "painless", "clear"]);
  assert.equal(checkup.urgency, "routine");
  assert.match(checkup.reason, /checkup/);
});

test("duration, pain pattern, visual appearance and gum bleeding contribute to routing", () => {
  for (const trigger of ["cold", "heat", "touch", "bite"]) {
    const result = assessQuickRoute(["unknown", trigger, "seconds", "hours", "clear"]);
    assert.equal(result.department, "endodontics");
    assert.equal(result.urgency, "routine");
  }
  assert.equal(assessQuickRoute(["unknown", "painless", "brush"]).department, "periodontics");
  assert.equal(assessQuickRoute(["multiple", "braces", "painless", "clear"]).department, "orthodontics");
  assert.equal(assessQuickRoute(["single", "replacement", "painless", "clear"]).department, "prosthodontics");
  assert.equal(assessQuickRoute(["patch", "painless", "weeks", "clear"]).urgency, "urgent");
  for (const pain of ["lingers", "spontaneous", "severe"]) {
    assert.equal(assessQuickRoute(["single", pain, "days", "clear"]).urgency, "urgent");
  }
  for (const flag of ["fever", "injury", "unsure", "unprovoked"]) {
    assert.equal(assessQuickRoute(["child", "painless", flag]).urgency, "urgent");
  }
});

test("emergency signs override routine intent, conflicting choices and incomplete inputs", () => {
  for (const [choice, code] of Object.entries({
    airway: "airway_or_swallowing", bleeding: "uncontrolled_bleeding",
    spreading: "spreading_swelling", trauma: "major_trauma",
  })) {
    for (const ids of [[choice], ["braces", "painless", "clear", choice, "unsure"]]) {
      const result = assessQuickRoute(ids, "zh");
      assert.equal(result.urgency, "emergency");
      assert.equal(result.department, "emergency");
      assert.equal(result.quickDisplay.urgency, "紧急");
      assert.ok(result.redFlags.includes(code));
    }
  }
});

test("a multi-select retains compatible cues and replaces conflicting choices", () => {
  const select = (step, ...ids) => [...ids.reduce((old, id) => toggleQuickChoice(old, step, id), new Set())];
  assert.deepEqual(select(0, "single", "child", "spot"), ["child", "spot"]);
  assert.deepEqual(select(0, "single", "unknown"), ["unknown"]);
  assert.deepEqual(select(0, "checkup", "unknown", "spot"), ["spot"]);
  assert.deepEqual(select(1, "cold", "heat", "seconds", "lingers"), ["cold", "heat", "lingers"]);
  assert.deepEqual(select(1, "cold", "days", "painless", "weeks"), ["painless", "weeks"]);
  assert.deepEqual(select(1, "painless", "touch", "touch"), []);
  assert.deepEqual(select(2, "clear", "brush", "fever"), ["brush", "fever"]);
  assert.deepEqual(select(2, "brush", "clear"), ["clear"]);
});
