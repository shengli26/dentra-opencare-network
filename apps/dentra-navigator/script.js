import { knownClinic, publicSlots, requestBooking } from "./clinic-lookup.js";
import { assessTriage, CLINICAL_RULE_VERSION } from "./shared/clinical-rules/index.js";
import { SCHEMA_VERSION } from "./shared/shared-schemas/index.js";
import { assessQuickRoute, mountQuickRoute } from "./quick-route.js";
import { clearWaitlist, clinicSummary, renderAlternatives, renderServices, searchState, showAlternatives } from "./access-options.js";

export class App {
  static PEER_IDS = ["aiya-dental-clinic", "peer-b-readonly-clinic"];

  // Per-page only. The input is never part of the agent's state or activity log.
  #caseKey = null;
  #pendingCheck = null;
  #warningAnswer;

  constructor(documentRef = document) {
    this.document = documentRef;
    this.triage = null;
    this.schedules = new Map();
    this.peers = [];
    this.selectedPeerId = null;
    this.permissions = new Map();
    this.provenance = [];
    this.caseEpoch = 0;
    this.editing = false;
    this.waitlist = null;
    this.localSearch = {};
    this.version = 0;
  }

  getState() {
    const { kind, matches, checked } = searchState(this);
    return {
      today: new Date().toISOString().slice(0, 10),
      ruleVersion: CLINICAL_RULE_VERSION,
      schemaVersion: SCHEMA_VERSION,
      triage: this.triage ? structuredClone(this.triage) : null,
      scheduling: {
        status: this.editing ? "editing" : !this.triage ? "not_assessed" :
          this.receipt ? "demo_confirmed" : kind,
        schedule: "Fixed demo · Jan 9–11, 2027 · Wuhan (UTC+8)",
        checked, matches,
        localOptions: showAlternatives(this, kind),
      },
      peers: structuredClone(this.peers),
      selectedPeerId: this.selectedPeerId,
      permissions: structuredClone([...this.permissions.values()]),
      provenance: structuredClone(this.provenance.slice(-12)),
      version: this.version,
      limits: [
        "No diagnosis, prescription or treatment recommendation",
        "No identity verification or payment",
        "All appointment data is simulated in this build",
      ],
    };
  }

  assess(profile) {
    return assessTriage(profile);
  }

  currentOrigin() {
    return typeof location === "undefined" ? "http://127.0.0.1:8080" : location.origin;
  }

  static textKey(profile) {
    return JSON.stringify(["text", String(profile.symptoms ?? "").trim(),
      profile.ageGroup ?? "", profile.duration ?? "", String(profile.temperatureC ?? "").trim()]);
  }

  applyAssessment(profile) {
    const input = { ...profile };
    return this.#review(App.textKey(input), answer => assessTriage(input, answer));
  }

  applyQuickAssessment(ids, lang = "en") {
    const choices = [...new Set(ids)].sort();
    return this.#review(JSON.stringify(["quick", choices]),
      answer => assessQuickRoute(choices, lang, answer));
  }

  applyChatAssessment(profile) {
    const assessment = this.assess(profile);
    if (!assessment.ok) return assessment;
    if (assessment.urgency === "routine" && (!profile.duration || !profile.ageGroup)) {
      return { ok: false, reason: "Ask for age group and duration before routine routing." };
    }
    if (this.document && this.#caseKey !== App.textKey(profile)) {
      this.quick.reset();
      this.showMode("text");
      const form = this.document.querySelector("#triage-form");
      form.reset();
      form.elements.symptoms.setCustomValidity("");
      for (const field of ["symptoms", "ageGroup", "duration", "temperatureC"]) {
        form.elements[field].value = profile[field] ?? "";
      }
    }
    return this.applyAssessment(profile);
  }

  #review(key, run) {
    if (this.triage && key === this.#caseKey && !this.editing) {
      // Reopening an unchanged result (including in another language) is read-only.
      const view = run(this.#warningAnswer);
      if (view.quickSummary && view.quickSummary !== this.quickSummary) {
        this.quickSummary = view.quickSummary;
        this.quickDisplay = view.quickDisplay;
        this.renderTriage();
        this.renderPeers();
      }
      if (view.needsClarification) this.#pendingCheck = run;
      return structuredClone(this.triage);
    }
    return this.acceptResult(run(), key, run);
  }

  confirmWarning(answer, epoch) {
    if (epoch !== this.caseEpoch || !this.#pendingCheck || !this.triage?.needsClarification ||
        !["yes", "no", "unsure"].includes(answer)) return { ok: false };
    const result = this.#pendingCheck(answer);
    return this.acceptResult(result, this.#caseKey, null, answer);
  }

  acceptResult({ quickSummary, quickDisplay, ...result }, key = null, run = null, answer) {
    if (!result.ok) return result;
    this.#caseKey = key;
    this.#pendingCheck = result.needsClarification ? run : null;
    this.#warningAnswer = answer;
    this.resetLookup();
    this.permissions.clear();
    this.selectedPeerId = null;
    this.editing = false;
    // Choice labels are for the visitor only. Never include them in getState or the log.
    this.quickSummary = quickSummary;
    this.quickDisplay = quickDisplay;
    this.triage = result;
    this.version += 1;
    this.record("triage", this.currentOrigin(), "assess_symptoms", result.urgency);
    this.renderTriage();
    this.renderPeers();
    return structuredClone(result);
  }

  beginEdit() {
    if (this.editing) return;
    this.editing = true;
    this.#caseKey = null;
    this.#warningAnswer = undefined;
    this.#pendingCheck = null;
    this.resetLookup();
    this.permissions.clear();
    this.selectedPeerId = null;
    this.triage = null;
    this.quickDisplay = this.quickSummary = null;
    this.version++;
    const box = this.document?.querySelector("#triage-result");
    if (box) {
      box.lang = "en";
      box.removeAttribute("data-urgency");
      box.classList.add("empty");
      box.replaceChildren(App.element("h3", "Finish this check first"),
        App.element("p", "Scheduling is paused. A new case clears earlier matches, holds, waitlist entries and clinic permissions."),
        App.element("p", "完成本次分诊后才能查询号源。更改病例将清除原有匹配、候补和授权。", "microcopy"));
    }
    this.renderPeers();
  }

  async readPeerDirectory() {
    const response = await fetch(new URL("agent-directory.json", import.meta.url));
    if (!response.ok) throw new Error(`Peer directory answered ${response.status}.`);
    const directory = await response.json();
    return {
      ...directory,
      peers: directory.peers.map((peer) => ({
        ...peer,
        trust: this.assessPeerTrust(peer),
      })),
    };
  }

  async refreshPeerDirectory() {
    const button = this.document?.querySelector("#refresh-peers");
    const status = this.document?.querySelector("#directory-status");
    if (button) {
      button.disabled = true;
      button.textContent = "Refreshing…";
    }
    if (status) status.textContent = "Refreshing the public directory…";
    try {
      const directory = await this.readPeerDirectory();
      this.peers = directory.peers;
      this.version += 1;
      this.record("discovery", this.currentOrigin(), "agent-directory.json", `found:${this.peers.length}`);
      this.renderTriage();
      this.renderPeers();
      if (status) {
        const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        status.textContent = `Directory refreshed · ${this.peers.length} peers · ${time}`;
      }
      return structuredClone(directory);
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = "Refresh directory";
      }
    }
  }

  assessPeerTrust(peer) {
    const exactOrigin = (() => {
      try { return new URL(peer.networkUrl).origin === peer.origin; } catch { return false; }
    })();
    const localDemo = peer.origin.startsWith("http://localhost")
      || peer.origin.startsWith("http://127.0.0.1")
      || peer.origin.startsWith("http://[::1]");
    const checks = [
      { name: "approved_endpoint", passed: knownClinic(peer) },
      { name: "exact_origin", passed: exactOrigin },
      { name: "network_url", passed: peer.networkUrl.endsWith(peer.networkName) },
      { name: "manifest_version", passed: Boolean(peer.manifestVersion) },
      { name: "secure_transport", passed: peer.origin.startsWith("https://") || localDemo, detail: localDemo ? "Loopback allowed for local development" : "HTTPS required" },
    ];
    return {
      peerId: peer.id,
      status: checks.every((check) => check.passed) ? "pass" : "fail",
      checks,
      observedAt: new Date().toISOString(),
    };
  }

  selectPeer(peerId) {
    if (this.paused) return { ok: false, reason: "Clinic actions are paused for this case." };
    if (!App.PEER_IDS.includes(peerId) || !this.peers.some((peer) => peer.id === peerId && knownClinic(peer) && peer.trust.status === "pass")) {
      return { ok: false, reason: "Choose a peer returned by the public directory.", field: "peerId" };
    }
    if (this.selectedPeerId === peerId) {
      return { ok: true, selectedPeerId: peerId, unchanged: true, version: this.version };
    }
    this.selectedPeerId = peerId;
    const saved = this.permissions.get(peerId);
    for (const input of this.document?.querySelectorAll("#permission-card input") || []) {
      input.checked = saved ? saved.fields.includes(input.value) : input.defaultChecked;
    }
    const message = this.document?.querySelector("#permission-status");
    if (message) message.textContent = "";
    this.version += 1;
    this.record("selection", this.currentOrigin(), "select_peer", peerId);
    this.renderPeers();
    this.renderPermissions();
    return { ok: true, selectedPeerId: peerId, unchanged: false, version: this.version };
  }

  setPermission({ peerId, scope, fields }) {
    if (this.paused) return { ok: false, reason: "Clinic actions are paused for this case." };
    if (!peerId || peerId !== this.selectedPeerId || !this.peers.some(p => p.id === peerId && knownClinic(p))) {
      return { ok: false, reason: "Select this peer before granting permission.", field: "peerId" };
    }
    const allowedScopes = ["once", "session", "denied"];
    if (!allowedScopes.includes(scope)) {
      return { ok: false, reason: "Choose allow once, allow for session or deny.", field: "scope" };
    }
    const allowedFields = ["department", "urgency", "preferredDate", "language"];
    const requestedFields = new Set(fields || []);
    const cleanFields = allowedFields.filter((field) => requestedFields.has(field));
    const grant = {
      peerId,
      scope,
      fields: scope === "denied" ? [] : cleanFields,
      grantedAt: new Date().toISOString(),
    };
    const existing = this.permissions.get(peerId);
    const unchanged = existing
      && existing.scope === grant.scope
      && existing.fields.length === grant.fields.length
      && existing.fields.every((field, index) => field === grant.fields[index]);
    if (unchanged) {
      this.renderPermissions();
      return { ok: true, grant: structuredClone(existing), unchanged: true, version: this.version };
    }
    if (scope === "denied") {
      this.caseEpoch++;
      const peer = this.peers.find(p => p.id === peerId);
      if (peer) this.runtimeGrants?.delete(new URL(peer.origin).host);
      this.schedules.delete(peerId);
      if (this.lookupPeer === peerId) this.lookup?.abort();
    }
    this.permissions.set(peerId, grant);
    this.version += 1;
    this.record("consent", this.currentOrigin(), "set_peer_permission", `${peerId}:${scope}`);
    this.renderPeers();
    return { ok: true, grant: structuredClone(grant), unchanged: false, version: this.version };
  }

  revokePermission(peerId) {
    const existed = this.permissions.delete(peerId);
    if (!existed) return { ok: false, reason: "This peer has no active grant.", field: "peerId" };
    this.caseEpoch++;
    const peer = this.peers.find(p => p.id === peerId);
    if (peer) this.runtimeGrants?.delete(new URL(peer.origin).host);
    this.version += 1;
    this.record("consent", this.currentOrigin(), "revoke_peer_permission", `${peerId}:revoked`);
    this.renderPeers();
    return { ok: true, peerId, version: this.version };
  }

  record(stage, sourceOrigin, tool, outcome) {
    this.provenance.push({
      requestId: crypto.randomUUID(),
      stage,
      sourceOrigin,
      tool,
      manifestVersion: "0.1.1",
      ruleVersion: CLINICAL_RULE_VERSION,
      observedAt: new Date().toISOString(),
      outcome,
    });
    this.renderProvenance();
  }

  resetLookup() {
    this.caseEpoch++;
    this.runtimeGrants?.clear();
    const dialog = this.document?.querySelector("#lookup-dialog");
    if (dialog?.open) {
      dialog.onclose = null;
      this.document.querySelector("#lookup-allow").onclick = null;
      dialog.close();
    }
    this.lookup?.abort();
    this.lookup = null;
    this.lookupPeer = null;
    this.schedules.clear();
    this.receipt = null;
    clearWaitlist(this);
    this.localSearch = {};
    const permissionStatus = this.document?.querySelector("#permission-status");
    if (permissionStatus) permissionStatus.textContent = "";
    const box = this.document?.querySelector("#lookup-receipt");
    if (box) box.hidden = true;
  }

  get paused() {
    return this.editing || Boolean(this.triage && this.triage.urgency !== "routine");
  }

  renderAvailability(card, peer) {
    const el = App.element;
    const schedule = this.schedules.get(peer.id);
    const panel = el("div", "", "schedule");
    const locked = this.paused || peer.trust.status !== "pass" ||
      this.permissions.get(peer.id)?.scope === "denied";
    if (locked) {
      const denied = this.permissions.get(peer.id)?.scope === "denied";
      panel.append(el("p", this.paused ? "Demo scheduling paused." :
        denied ? "You denied access to this clinic." : "Technical checks failed. Lookup paused."));
      if (denied && !this.paused) panel.append(App.link("#activity", "Review permissions"));
    } else if (schedule?.error) {
      panel.append(el("p", "Could not verify this schedule. No appointment was requested."));
    } else if (schedule) {
      const match = schedule.filter(s => !this.triage || s.department === this.triage.department);
      const label = match.length ? match.length + (match.length === 1 ? " matching slot" : " matching slots") : "No matching slots";
      panel.append(el("strong", match.length ? label : clinicSummary(this, peer)));
      for (const slot of match) {
        const line = el("div", "", "slot-row");
        const text = el("span", slot.date + " · " + slot.time);
        text.append(el("small", slot.department.replaceAll("_", " ")));
        line.append(text);
        if (peer.writeEnabled && this.triage && !this.receipt && !this.localSearch.hold) {
          const book = el("button", "Book demo", "button secondary");
          book.type = "button";
          book.disabled = Boolean(this.lookup);
          book.onclick = () => this.confirmAction(peer, slot);
          line.append(book);
        }
        panel.append(line);
      }
      panel.append(el("p", "Received " + schedule.length + " slots · 0 patient fields sent", "privacy"));
      if (!this.triage) panel.append(App.link("#triage", "Run safety routing to try booking"));
      if (!peer.writeEnabled) panel.append(el("small", "This clinic only publishes availability."));
    }
    if (!locked && !this.receipt) {
      const read = el("button", schedule ? "Refresh availability" : "Check availability", "button primary");
      if (this.lookup && this.lookupPeer === peer.id) read.textContent = "Waiting for clinic…";
      read.type = "button";
      read.disabled = Boolean(this.lookup);
      read.onclick = () => this.confirmAction(peer);
      panel.append(read);
    }
    card.append(panel);
  }

  confirmAction(peer, slot = null) {
    if (this.lookup || this.paused || this.receipt || (slot && this.localSearch.hold) || !knownClinic(peer) ||
        this.permissions.get(peer.id)?.scope === "denied" || !this.peers.includes(peer)) return;
    if (slot && (!this.triage || slot.department !== this.triage.department ||
        !this.schedules.get(peer.id)?.includes(slot) || !peer.writeEnabled)) return;
    const dialog = this.document.querySelector("#lookup-dialog");
    const action = slot ? "book_demo_appointment" : "search_slots";
    const args = slot ? { slotId: slot.id } : {};
    this.document.querySelector("#lookup-label").textContent = slot ? "Clinic confirmation" : "One read · No booking";
    this.document.querySelector("#lookup-title").textContent = slot ? "Continue with " + peer.name + "?" : "Contact " + peer.name + "?";
    this.document.querySelector("#lookup-body").textContent = slot
      ? "Review " + slot.date + " at " + slot.time + " in the clinic window. Use fictional details such as Alex Demo and 0000000000. Only the slot ID goes out. The clinic returns a demo receipt without a name or phone."
      : "Allow one request for all public demo slots. The clinic sees a browser connection, but receives no symptoms, department or identity fields. This is separate from AI chat.";
    this.document.querySelector("#lookup-preview").textContent = peer.origin + "\n" + action + "(" + JSON.stringify(args) + ")";
    const allow = this.document.querySelector("#lookup-allow");
    allow.textContent = slot ? "Open clinic window" : "Allow one lookup";
    dialog.returnValue = "";
    const epoch = this.caseEpoch;
    dialog.onclose = () => {
      if (dialog.returnValue !== "allow") {
        this.record("cancelled", this.currentOrigin(), action, peer.id + " · nothing sent");
        this.notice("Cancelled. No request sent to " + peer.name + ".");
      }
    };
    allow.onclick = event => {
      event.preventDefault();
      dialog.close("allow");
      if (epoch !== this.caseEpoch || this.paused || !this.peers.includes(peer) || this.permissions.get(peer.id)?.scope === "denied") return;
      void this.performAction(peer, slot, action);
    };
    dialog.showModal();
  }

  notice(message) {
    const box = this.document.querySelector("#lookup-receipt");
    box.hidden = false;
    box.textContent = message;
  }

  async performAction(peer, slot, action) {
    const controller = new AbortController();
    this.lookup = controller;
    this.lookupPeer = peer.id;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(slot ? 180000 : 30000)]);
    this.record("approved", this.currentOrigin(), action, peer.id + (slot ? " · slot ID only" : " · no patient fields"));
    this.notice(slot ? "Waiting for clinic confirmation…" : "Reading the public schedule from " + peer.name + "…");
    this.renderPeers();
    try {
      if (slot) {
        const receipt = await requestBooking(peer, slot, signal);
        if (this.lookup !== controller) return;
        this.receipt = receipt;
        if (receipt) {
          clearWaitlist(this);
          this.localSearch = {};
        }
        this.record("booking", peer.origin, action, receipt || "not confirmed");
        this.notice(receipt ? "Demo confirmed · " + receipt + " · " + slot.date + " at " + slot.time +
          " · " + peer.name + ". No name or phone returned. No real appointment was made."
          : "The clinic did not confirm a booking.");
        if (receipt) this.document.querySelector("#lookup-receipt").scrollIntoView({ block: "center" });
      } else {
        const slots = await publicSlots(peer, signal);
        if (this.lookup !== controller) return;
        this.schedules.set(peer.id, slots);
        this.record("read", peer.origin, action, peer.id + " · " + slots.length + " slots");
        this.notice(peer.name + " returned its public schedule. No patient fields were sent.");
      }
    } catch {
      if (this.lookup !== controller) return;
      if (controller.signal.aborted) {
        this.notice("Access stopped. Any earlier request cannot be recalled.");
        return;
      }
      if (!slot) this.schedules.set(peer.id, { error: true });
      this.record("unconfirmed", peer.origin, action, peer.id);
      this.notice(slot ? "No receipt received. Check the clinic window before trying again. Allow popups to open it." :
        "Schedule unavailable. Check your connection or visit the clinic directly.");
    } finally {
      if (this.lookup === controller) {
        this.lookup = null;
        this.renderPeers();
      }
    }
  }

  static link(href, text, className = "") {
    const link = App.element("a", text, className);
    link.href = href;
    return link;
  }

  renderWarningQuestion(box) {
    const epoch = this.caseEpoch;
    const zh = Boolean(this.quickDisplay) || /[\u3400-\u9fff]/.test(this.document.querySelector("#symptoms").value);
    const group = App.element("fieldset", "", "warning-check");
    group.lang = zh ? "zh-Hans" : "en";
    const question = zh
      ? "现在有呼吸或吞咽困难、出血不止、肿胀快速扩大或波及眼周或颈部、严重颌面部外伤中的任何一项吗？"
      : "Is any of this happening now? Trouble breathing or swallowing, bleeding that will not stop, fast-spreading or eye/neck swelling, or a serious face or jaw injury.";
    group.append(App.element("legend", question));
    if (zh) group.append(App.element("p", "如确有上述情况，请立即寻求急救，不要等候预约。"));
    for (const [answer, label, cn] of [["yes", "Yes", "有"], ["no", "None now", "现在都没有"], ["unsure", "Not sure", "不确定"]]) {
      const button = App.element("button", zh ? cn : label, "button secondary");
      button.type = "button";
      button.dataset.warning = answer;
      button.onclick = () => {
        if (!button.isConnected) return;
        if (this.confirmWarning(answer, epoch).ok) box.focus();
      };
      group.append(button);
    }
    box.append(group);
  }

  renderTriage() {
    if (!this.document) return;
    const box = this.document.querySelector("#triage-result");
    if (!box || !this.triage) return;
    const view = this.quickDisplay;
    box.lang = view ? "zh-Hans" : "en";
    box.classList.remove("empty");
    box.dataset.urgency = this.triage.urgency;
    box.replaceChildren(
      App.element("p", view?.urgency ?? this.triage.urgency, "urgency"),
      App.element("h3", this.triage.needsClarification
        ? (view ? "请确认当前警示症状" : "Check current warning signs")
        : (view?.department ?? this.triage.departmentLabel)),
      App.element("p", view?.reason ?? this.triage.reason),
    );
    if (this.triage.needsClarification) this.renderWarningQuestion(box);
    if (this.quickSummary) box.append(App.element("p", this.quickSummary, "choice-summary"));
    box.append(App.element("p", view?.disclaimer ?? this.triage.disclaimer, "microcopy"),
      App.element("p", (view ? "规则版本 " : "Rule version ") + this.triage.ruleVersion, "microcopy"));
    if (this.paused) {
      box.append(App.element("strong", view ? "当前已暂停模拟预约。" : "Demo booking paused for this case."));
    } else {
      const uncovered = searchState(this).kind === "unlisted";
      box.append(App.link("#peers", uncovered
        ? (view ? "查看候补和更多诊所 ↓" : "View waitlist & more clinics ↓")
        : (view ? "比较诊所排班 ↓" : "Compare clinic schedules ↓"), "button primary"));
    }
    box.append(App.link("#top", view ? "试试其他案例" : "Try another case", "another"));
  }

  renderPeers() {
    if (!this.document) return;
    const list = this.document.querySelector("#peer-list");
    if (!list) return;
    list.replaceChildren();
    const summary = this.document.querySelector("#match-summary");
    const state = searchState(this);
    const zh = Boolean(this.quickDisplay);
    for (const [id, text] of [
      ["peers-heading", "对比两家诊所"],
      ["schedule-period", "固定模拟排班 · 2027 年 1 月 9–11 日 · 武汉时间（UTC+8）。演示可随时重放。"],
      ["schedule-consent", "本地对比科室。每次查询排班前单独征求同意，不发送患者信息。"],
    ]) {
      const node = this.document.getElementById(id);
      node.dataset.english ??= node.textContent;
      node.textContent = zh ? text : node.dataset.english;
      node.lang = zh ? "zh-Hans" : "en";
    }
    for (const button of this.document.querySelectorAll("[data-example], #triage-form button, .route-modes button")) {
      button.disabled = Boolean(this.lookup);
    }
    this.document.querySelector("#quick-route").inert = Boolean(this.lookup);
    summary.textContent = this.editing ? "Finish the safety check before checking availability." :
      this.paused ? (zh ? "已暂停预约，请查看上方分诊提示。" : "Scheduling paused. See your safety result above.") :
      this.triage ? state.summary :
      "Browse public schedules or run safety routing to match a department.";
    renderAlternatives(this, state);
    if (!this.peers.length) {
      list.append(App.element("p", "Loading the public peer directory…"));
      return;
    }
    for (const peer of this.peers) {
      const card = App.element("article", "", `peer-card${peer.id === this.selectedPeerId ? " selected" : ""}`);
      const choose = App.element("button", peer.id === this.selectedPeerId ? "Selected for chat" : "Select for AI chat", "button secondary");
      choose.type = "button";
      choose.disabled = Boolean(this.lookup) || peer.trust.status !== "pass";
      choose.addEventListener("click", () => {
        this.selectPeer(peer.id);
        this.document.querySelector("#permission-card").scrollIntoView({ block: "center" });
      });
      const trust = App.element("div", "", "trust-row");
      trust.append(App.element("span", "", "trust-dot"), App.element("span", peer.trust.status === "pass" ? "Technical checks passed" : "Trust check failed"));
      card.append(
        App.element("p", peer.writeEnabled ? (zh ? "可查询和模拟预约" : "Read + booking") : (zh ? "仅查询" : "Read only"), "status-chip"),
        App.element("h3", peer.name),
        App.element("p", peer.origin, "origin"),
        trust,
      );
      renderServices(this, card, peer);
      this.renderAvailability(card, peer);
      if (!this.paused) card.append(choose);
      list.append(card);
    }
    const permission = this.document.querySelector("#permission-card");
    const selected = this.peers.find((peer) => peer.id === this.selectedPeerId);
    if (permission) {
      permission.hidden = !selected || Boolean(this.paused);
      if (selected) this.document.querySelector("#permission-summary").textContent = `Share selected routing fields with ${selected.name}. No identity field is available here.`;
    }
    this.renderPermissions();
  }

  renderPermissions() {
    if (!this.document) return;
    const list = this.document.querySelector("#permission-list");
    if (!list) return;
    list.replaceChildren();
    const grants = [...this.permissions.values()];
    if (!this.selectedPeerId) this.document.querySelector("#permission-status").textContent = "";
    const selectedGrant = this.selectedPeerId ? this.permissions.get(this.selectedPeerId) : null;
    for (const button of this.document.querySelectorAll("[data-scope]")) {
      const active = selectedGrant?.scope === button.dataset.scope;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const next = this.document.querySelector("#continue-peer");
    const selectedPeer = this.peers.find((peer) => peer.id === this.selectedPeerId);
    if (next) {
      const canContinue = Boolean(selectedPeer && knownClinic(selectedPeer) && selectedGrant && selectedGrant.scope !== "denied" && !this.paused);
      next.hidden = !canContinue;
      if (canContinue) {
        next.href = selectedPeer.origin;
        next.textContent = `Open ${selectedPeer.name}`;
      }
    }
    if (!grants.length) {
      list.append(App.element("p", "No peer has permission."));
      return;
    }
    for (const grant of grants) {
      const row = App.element("div", "", "grant");
      const text = App.element("span", `${grant.peerId}: ${grant.scope} · ${grant.fields.join(", ") || "no fields"}`);
      const revoke = App.element("button", "Revoke", "button danger");
      revoke.type = "button";
      revoke.addEventListener("click", () => this.revokePermission(grant.peerId));
      row.append(text, revoke);
      list.append(row);
    }
  }

  renderProvenance() {
    if (!this.document) return;
    const list = this.document.querySelector("#provenance-list");
    if (!list) return;
    list.replaceChildren();
    const records = this.provenance.slice(-8).reverse();
    if (!records.length) {
      list.append(App.element("li", "No events yet."));
      return;
    }
    for (const record of records) {
      const time = new Date(record.observedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
      list.append(App.element("li", `${time} · ${record.stage} · ${record.tool} · ${record.outcome}`));
    }
  }

  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }

  showMode(mode) {
    const quick = mode === "quick";
    this.document.querySelector("#triage-form").hidden = quick;
    this.document.querySelector("#quick-route").hidden = !quick;
    this.document.querySelector("#choose-quick").setAttribute("aria-pressed", String(quick));
    this.document.querySelector("#choose-text").setAttribute("aria-pressed", String(!quick));
  }

  mount() {
    const form = this.document.querySelector("#triage-form");
    const symptoms = form.elements.symptoms;
    const container = this.document.querySelector("#quick-route");
    const focusResult = () => {
      const box = this.document.querySelector("#triage-result");
      box.focus({ preventScroll: true });
      box.scrollIntoView({ block: "center" });
    };
    this.quick = mountQuickRoute(container, {
      onChange: () => this.beginEdit(),
      onResult: (ids, lang) => {
        const result = this.applyQuickAssessment(ids, lang);
        if (result.ok) focusResult();
        return result;
      },
      onLanguage: (ids, lang) => this.applyQuickAssessment(ids, lang),
    });
    const switchMode = mode => {
      if (this.lookup || (mode === "quick") === !container.hidden) return;
      this.beginEdit();
      this.quick.reset();
      form.reset();
      symptoms.setCustomValidity("");
      this.showMode(mode);
    };
    this.document.querySelector("#start-quick").onclick = () => switchMode("quick");
    this.document.querySelector("#choose-quick").onclick = () => switchMode("quick");
    this.document.querySelector("#choose-text").onclick = () => switchMode("text");
    const examples = ["Wisdom tooth pain for two days", "最近几天刷牙时牙龈出血", "I have trouble swallowing", "I want braces for crooked teeth"];
    for (const button of this.document.querySelectorAll("[data-example]")) {
      button.addEventListener("click", () => {
        if (this.lookup) return;
        this.quick.reset();
        this.showMode("text");
        form.reset();
        symptoms.setCustomValidity("");
        symptoms.value = examples[Number(button.dataset.example)];
        if (button.dataset.example === "2") form.elements.duration.value = "hours";
        form.requestSubmit();
      });
    }
    form.addEventListener("input", () => {
      symptoms.setCustomValidity("");
      if (App.textKey(Object.fromEntries(new FormData(form))) !== this.#caseKey) this.beginEdit();
    });
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const result = this.applyAssessment({
        symptoms: data.get("symptoms"),
        duration: data.get("duration"),
        ageGroup: data.get("ageGroup"),
        temperatureC: data.get("temperatureC") || undefined,
      });
      symptoms.setCustomValidity(result.ok ? "" : result.reason);
      if (!result.ok) return symptoms.reportValidity();
      focusResult();
    });
    this.document.querySelector("#refresh-peers")?.addEventListener("click", () => {
      void this.refreshPeerDirectory().catch(() => {
        this.document.querySelector("#directory-status").textContent = "Refresh failed. Please try again.";
      });
    });
    for (const button of this.document.querySelectorAll("[data-scope]")) {
      button.addEventListener("click", () => {
        const fields = [...this.document.querySelectorAll("#permission-card input:checked")].map((input) => input.value);
        const result = this.setPermission({ peerId: this.selectedPeerId, scope: button.dataset.scope, fields });
        const scopeLabel = button.dataset.scope === "once" ? "Allowed once" : button.dataset.scope === "session" ? "Allowed for this session" : "Denied";
        this.document.querySelector("#permission-status").textContent = result.ok
          ? `${result.unchanged ? "Already saved" : "✓ Saved"}: ${scopeLabel}. ${button.dataset.scope === "denied" ? "No routing fields will be shared." : "Use the button below to open the selected clinic; the official Runtime asks again before an agent call."}`
          : result.reason;
      });
    }
    this.renderPeers();
    void this.refreshPeerDirectory().catch((error) => {
      const list = this.document.querySelector("#peer-list");
      if (list) list.replaceChildren(App.element("p", `Could not load the directory: ${error.message}`));
      const status = this.document.querySelector("#directory-status");
      if (status) status.textContent = `Directory refresh failed: ${error.message}`;
    });
  }
}

App.page = typeof document === "undefined" ? null : new App(document);
if (App.page) App.page.mount();
