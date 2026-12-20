import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { assessTriage } from "../packages/clinical-rules/index.js";
import { assessQuickRoute } from "../apps/dentra-navigator/quick-route.js";
import { App } from "../apps/dentra-navigator/script.js";

// Fictional inputs exercise software behavior only. The original 28 PRD cases
// still run separately, including the 13 fixed scheduling scenarios.
const read = async name => JSON.parse(await readFile(new URL(name, import.meta.url), "utf8"));
const original = await read("./clinical-cases.json");
const cases = await read("./safety-cases.json");

test("the bilingual routing matrix contains over 100 distinct profiles", () => {
  const all = [...original, ...cases];
  const keys = all.map(({ input: { symptoms, duration = "days", ageGroup = "adult", temperatureC } }) =>
    JSON.stringify([symptoms.trim().toLowerCase(), duration, ageGroup, temperatureC]));
  assert.equal(new Set(keys).size, all.length);
  assert.equal(new Set(all.map(c => c.id)).size, all.length);
  assert.ok(all.length > 100);
});

function check(result, expected, source) {
  assert.equal(result.ok, true, source);
  assert.equal(result.urgency, expected.urgency, source);
  if (expected.department) assert.equal(result.department, expected.department, source);
  if (expected.redFlag) assert.ok(result.redFlags.includes(expected.redFlag), source);
  if (expected.needsClarification) assert.equal(result.needsClarification, true, source);
}

for (const { id, input, expect, quick } of cases) {
  test(`${id} ${input.symptoms}`, () => {
    check(assessTriage(input), expect, "shared rules");
    const profile = { duration: "days", ageGroup: "adult", ...input };
    for (const action of ["applyAssessment", "applyChatAssessment"]) {
      const app = new App(null);
      check(app[action](profile), expect, action);
      assert.equal(app.paused, expect.urgency !== "routine", action);
    }
    if (quick) {
      for (const lang of ["en", "zh"]) {
        check(assessQuickRoute(quick, lang), expect, "quick route " + lang);
      }
    }
  });
}
