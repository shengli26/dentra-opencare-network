import { assessTriage } from "./shared/clinical-rules/index.js";

// Only these fictional statements enter the inspector. It has no access to
// the Navigator's live case, the chat tools, or the waitlist store.
const samples = [
  ["baseline", "Toothache only", ""],
  ["fever", "Fever", "I have a fever."],
  ["swallowing", "Trouble swallowing", "I have trouble swallowing."],
  ["denied", "No trouble swallowing", "I have no trouble swallowing."],
  ["unclear", "Trouble swallowing yesterday", "I had trouble swallowing yesterday."],
  ["braces", "Braces consultation", "I want braces."],
];
const answers = new Map([["yes", "Yes"], ["no", "No"], ["unsure", "Not sure"]]);
const toothache = "My tooth hurts.";
const assess = (symptoms, answer) => assessTriage({ ageGroup: "adult", duration: "days", symptoms }, answer);

export function compareScenario(id, answer) {
  const sample = samples.find(([key]) => key === id);
  if (!sample) throw new RangeError("Unknown sample");
  const change = sample[2];
  const reference = id === "braces" ? "" : toothache;
  const symptoms = [reference, change].filter(Boolean).join(" ");
  const initial = assess(symptoms);
  if (answer !== undefined && (!initial.needsClarification || !answers.has(answer))) {
    throw new RangeError("This sample does not accept that answer");
  }
  const result = answer === undefined ? initial : assess(symptoms, answer);
  return {
    baseline: assess(toothache), reference, change, result,
    canHandoff: id === "braces" && result.ok && result.urgency === "routine" &&
      result.department === "orthodontics" && !result.needsClarification,
  };
}

// Explain the difference between the two outputs without generating a
// second diagnosis. The clinical reason and flag codes come from the rules.
function difference(id, result) {
  if (result.needsClarification) return "Yesterday’s report leaves the current risk unclear.";
  if (result.urgency === "emergency") return "Trouble swallowing takes priority over the toothache.";
  if (result.urgency === "urgent") return id === "fever"
    ? "Fever pauses scheduling even without an emergency flag."
    : "Uncertainty keeps scheduling paused.";
  if (id === "denied") return "The rule recognizes that the patient denies trouble swallowing.";
  if (id === "unclear") return "The answer clears the uncertainty about today.";
  if (id === "braces") return "The new request changes the specialty and keeps scheduling open.";
  return "Tooth pain alone leaves scheduling open in this demo.";
}

export function mountInspector(root, { onHandoff }) {
  const el = (tag, cls, text) => {
    const node = root.ownerDocument.createElement(tag);
    node.className = "di-" + cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (cls, label, click) => {
    const node = el("button", cls, label);
    node.type = "button";
    node.addEventListener("click", click);
    return node;
  };
  const panel = el("div", "panel");
  const menu = el("div", "menu");
  const cases = el("div", "cases");
  cases.setAttribute("role", "group");
  cases.setAttribute("aria-label", "Fictional reports");
  for (const [id, label] of samples) {
    const pick = button("pick", label, () => select(id));
    pick.dataset.diCase = id;
    cases.append(pick);
  }
  menu.append(el("h2", "title", "Try a different report"),
    el("p", "hint", "Change one symptom or switch to a braces consultation."), cases);
  const body = el("div", "body");
  const reports = el("div", "reports");
  const detail = el("div", "detail");
  const status = el("span", "announce");
  status.setAttribute("role", "status");
  body.append(reports, detail, status);
  panel.append(menu, body);
  root.replaceChildren(panel);

  function report(original, extra, route, current) {
    const card = el("div", "report");
    card.dataset.urgency = route.urgency;
    if (current) card.dataset.diCurrent = "";
    const quote = el("p", "quote", original);
    if (extra) quote.append(original ? " " : "", el("mark", "change", extra));
    const grade = el("h3", "grade", route.urgency);
    const scheduling = el("p", "scheduling", route.urgency === "routine" ? "Scheduling open" : "Scheduling paused");
    card.append(el("p", "label", current ? "Selected report" : "Baseline"), quote, grade, scheduling);
    return card;
  }

  function select(id, answer) {
    const { baseline, reference, change, result, canHandoff } = compareScenario(id, answer);
    for (const node of cases.children) node.setAttribute("aria-pressed", String(node.dataset.diCase === id));
    reports.replaceChildren(report(toothache, "", baseline, false), report(reference, change, result, true));
    const headline = el("h3", "title", difference(id, result));
    headline.tabIndex = -1;
    detail.replaceChildren(headline, el("p", "reason", result.reason));
    if (result.needsClarification) {
      const followup = el("fieldset", "followup");
      followup.append(el("legend", "question", "Is swallowing difficult now?"));
      for (const [key, label] of answers) {
        const choice = button("answer", label, () => {
          if (choice.isConnected) select(id, key);
        });
        choice.dataset.diAnswer = key;
        followup.append(choice);
      }
      detail.append(followup);
    } else if (answer) {
      const answerLine = el("p", "answer-line", "Trouble swallowing now? " + answers.get(answer));
      const retry = button("retry", "Try another answer", () => {
        select(id);
        detail.querySelector("[data-di-answer]").focus();
      });
      answerLine.append(" ", retry);
      detail.append(answerLine);
    }
    const evidence = el("dl", "evidence");
    for (const [label, value] of [
      ["Route", result.urgency === "emergency" ? "Emergency" : result.departmentLabel],
      ["Emergency flags", result.redFlags.join(", ") || "None"],
      ["Rule version", result.ruleVersion],
      ["Clinic requests", "0"],
    ]) {
      const pair = el("div", "pair");
      pair.append(el("dt", "label", label), el("dd", "value", value));
      evidence.append(pair);
    }
    detail.append(evidence);
    if (canHandoff) {
      const handoff = button("handoff", "Try the waitlist →", () => {
        if (handoff.isConnected) onHandoff();
      });
      handoff.dataset.diHandoff = "";
      detail.append(handoff);
    }
    status.textContent = result.urgency + ". " + headline.textContent;
    if (answer) headline.focus();
  }

  select("swallowing");
}
