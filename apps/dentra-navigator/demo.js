import { compareScenario, mountInspector } from "./demo-inspector.js";
import { cloudEnabled, createToken, waitlistRequest } from "./waitlist-client.js";
import { sessionRequest, sessionAvailable } from "./demo-session.js";

const get = id => document.getElementById(id);
const make = (tag, text, cls = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  return node;
};

// The handoff always uses this fixed, routine sample, never a report from
// the patient site or an unrelated comparison in the decision inspector.
const example = compareScenario("braces");
const storeKey = cloudEnabled ? "dentra.synthetic.waitlist.v1" : "dentra.synthetic.waitlist.tab.v1";
const request = cloudEnabled ? waitlistRequest : sessionRequest;
const times = { any: "Any time", am: "Morning", pm: "Afternoon" };
const states = ["waiting", "offered", "confirmed"];
let token = null, entry = null, preference = "pm", role = "patient";
let checking = true, busy = false, unavailable = false, problem = "", peers = [];
let initialized = false;
const isStaff = () => role === "staff";
const inHandoff = () => !get("waitlist").hidden;
const heading = get("task");

function setRole(next) {
  if (busy) return;
  role = next;
  render();
  heading.focus({ preventScroll: true });
}
function control(label, action, callback, cls = "") {
  const node = make("button", label, cls);
  node.type = "button";
  node.dataset.command = action;
  node.disabled = busy;
  node.onclick = () => { if (node.isConnected && !busy) callback(); };
  get("commands").append(node);
}
function action(label, name, cls = "") {
  control(label, name, () => send(name), cls);
}
function nextRole() {
  control(isStaff() ? "Return to patient →" : "Switch to clinic staff →", "switch",
    () => setRole(isStaff() ? "patient" : "staff"));
}
function remember(value) {
  token = value;
  try {
    if (value) sessionStorage.setItem(storeKey, value);
    else sessionStorage.removeItem(storeKey);
  } catch {
    unavailable = true;
  }
}
async function send(name) {
  if (busy || !inHandoff() || !example.canHandoff) return;
  if (name === "join" && !token) remember(createToken());
  if (!token) return;
  busy = true;
  problem = "";
  render();
  try {
    const result = await request(token, name, { preference });
    if (result && result.department !== example.result.department) throw Error("Different demo");
    if (!result) {
      remember(null);
      role = "patient";
      preference = "pm";
    }
    entry = result;
    if (entry) preference = entry.preference;
    checking = false;
  } catch {
    // A write might have succeeded before a network interruption. Always
    // read the saved state first so a retry does not submit a duplicate.
    problem = "Could not verify the saved state. Check again before continuing.";
    checking = true;
  } finally {
    busy = false;
    render();
    if (inHandoff()) heading.focus({ preventScroll: true });
  }
}
async function start() {
  initialized = true;
  try {
    const prior = sessionStorage.getItem(storeKey);
    if (/^[a-f0-9]{64}$/.test(prior)) token = prior;
  } catch { unavailable = true; }
  render();
  try {
    const response = await fetch("./agent-directory.json", {
      credentials: "omit", redirect: "error", signal: AbortSignal.timeout(6000)
    });
    if (response.ok) {
      const { peers: list } = await response.json();
      peers = list.filter(p => Array.isArray(p.departments) && typeof p.name === "string");
    }
  } catch { /* Missing directory never implies that a clinic is full. */ }
  if (token && inHandoff()) return send("read");
  checking = Boolean(token);
  render();
}

function route() {
  const waitlist = location.hash === "#waitlist";
  get("waitlist").hidden = !waitlist;
  get("decisions").hidden = waitlist;
  get("headline").textContent = waitlist ? "From waitlist to appointment" : "What changes a referral?";
  for (const id of ["decisions", "waitlist"]) {
    const link = get(id + "-link");
    if (get(id).hidden) link.removeAttribute("aria-current");
    else link.setAttribute("aria-current", "page");
  }
  if (waitlist) {
    if (!initialized) void start();
    else if (checking && token && !busy) void send("read");
    else render();
  }
  window.scrollTo(0, 0);
}

function timeline() {
  const list = get("timeline");
  const progress = checking ? -1 : states.indexOf(entry?.status);
  list.replaceChildren();
  const step = (title, detail, done) => {
    const item = make("li", "", done ? "done" : "future");
    item.append(make("strong", title), make("p", detail));
    list.append(item);
  };
  const absent = peers.length && peers.every(p => !p.departments.includes(example.result.department));
  step("Navigator · Orthodontics", absent ?
    peers.map(p => p.name).join(" and ") + " do not list this department in the local directory." :
    "The simulated braces case routes to orthodontics. No live schedule was requested.", true);
  if (checking) return;
  if (entry?.status === "cancelled") {
    step("Patient · Cancelled", "The request is closed. No slot was booked.", true);
    return;
  }
  step("Patient · Join", entry ? entry.reference + " · " + times[entry.preference] : "Choose a time preference.", progress >= 0);
  step("Clinic staff · Release", progress >= 1 ? "The matching rule selected " + entry.slot.slice(-5) + " for this request." :
    "Release a sample opening that fits the request.", progress >= 1);
  step("Patient · Confirm", progress === 2 ? "Demo appointment confirmed." : "Only the patient can accept the offer in this walkthrough.", progress === 2);
}
function details() {
  const box = make("div", "", "slip");
  const time = entry.slot ? entry.slot.slice(-5) : preference === "pm" ? "15:00" : "10:00";
  const row = (name, value) => {
    const line = make("div", "");
    line.append(make("span", name), make("strong", value));
    box.append(line);
  };
  row("Request", entry.reference);
  row("Department", "Orthodontics");
  row("Preference", times[entry.preference]);
  if (entry.slot || (isStaff() && entry.status === "waiting")) {
    row(entry.slot ? "Sample slot" : "Available to release", "Jan 11, 2027 · " + time);
  }
  get("content").append(box);
}
function chooseTime() {
  const field = make("fieldset", "");
  field.append(make("legend", "Preferred time"));
  for (const [key, label] of Object.entries(times)) {
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "preference";
    input.value = key;
    input.checked = preference === key;
    input.disabled = busy;
    input.onchange = () => { preference = key; };
    const item = make("label", "");
    item.append(input, make("span", label));
    field.append(item);
  }
  get("content").append(field, make("p", cloudEnabled
    ? "Joining saves the sample department, time preference, random reference, status and timestamps in DENTRA’s database for up to 30 days. No symptoms or contact details are sent."
    : "This simulation stays in this browser tab. No request is sent to a server or clinic.", "disclosure"));
}

function render() {
  const staff = isStaff();
  const status = entry?.status;
  get("content").replaceChildren();
  get("commands").replaceChildren();
  for (const button of document.querySelectorAll("[data-role]")) {
    button.disabled = busy;
    button.setAttribute("aria-pressed", String(button.dataset.role === role));
  }
  get("role-name").textContent = staff ? "Clinic staff · Simulation" : "Patient · Simulation";
  const transient = unavailable || (!cloudEnabled && !sessionAvailable());
  get("sync").textContent = busy ? "Updating…" : checking ? "Checking" : !entry ? "Sample" :
    cloudEnabled ? "Saved in D1" : transient ? "In memory" : "This tab";
  get("feedback").textContent = problem || (busy ? "Updating the simulation…" :
    transient ? "This browser cannot resume a saved request after reload." :
    !entry ? "" : cloudEnabled ? "Refresh this tab to see the saved state. No public request list is available." :
    "This tab keeps the sample on refresh. No cloud copy is saved.");
  timeline();
  function describe(title, body) {
    heading.textContent = title;
    get("direction").textContent = body;
  }
  if (!example.canHandoff) {
    describe("Scheduling paused", "This sample no longer passes the routine routing check.");
  } else if (checking) {
    describe(problem ? "Check saved request" : "Loading this case…", "Only this tab’s simulated request is accessible.");
    if (problem) action("Check again", "read");
  } else if (!entry && !staff) {
    describe("Join the orthodontics waitlist", "A fictional patient wants braces. Try a cancellation opening at a simulated partner clinic.");
    chooseTime();
    action("Join & save demo request", "join");
  } else if (!entry) {
    describe("No request yet", "Switch to the patient role to create this tab’s sample request.");
    nextRole();
  } else if (status === "waiting") {
    describe(staff ? "Release a cancellation slot" : "You’re on the waitlist",
      staff ? "The matching rule checks the specialty and time preference. Releasing a slot creates an offer for the patient to review." :
      "Switch to clinic staff to release a sample slot. Nothing has been booked.");
    details();
    if (staff) action("Release matching slot", "release");
    else { nextRole(); action("Leave waitlist", "cancel", "quiet"); }
  } else if (status === "offered") {
    describe(staff ? "Offer ready for the patient" : "Review the offered slot",
      staff ? "The sample opening matches this request. Only the patient role can confirm it." :
      "Accept this fictional appointment or decline and leave the waitlist. No messages will be sent.");
    details();
    if (staff) nextRole();
    else { action("Confirm demo appointment", "confirm"); action("Decline & leave", "cancel", "quiet"); }
  } else {
    const done = status === "confirmed";
    describe(done ? "Demo appointment confirmed" : "Request cancelled",
      done ? "The patient accepted the offer. No real appointment was made." :
        "The waitlist request is closed. No real appointment was made.");
    details();
    action("Start a new simulation", "reset", "quiet");
  }
}
for (const button of document.querySelectorAll("[data-role]")) {
  button.addEventListener("click", () => setRole(button.dataset.role));
}
mountInspector(get("decisions"), { onHandoff: () => { location.hash = "waitlist"; } });
window.addEventListener("hashchange", route);
route();
