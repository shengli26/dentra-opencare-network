import { knownClinic, publicSlots, requestBooking } from "./clinic-lookup.js";
import { assessTriage, CLINICAL_RULE_VERSION } from "./shared/clinical-rules/index.js";
import { SCHEMA_VERSION } from "./shared/shared-schemas/index.js";

export class App {
  static PEER_IDS = ["aiya-dental-clinic", "peer-b-readonly-clinic"];

  constructor(documentRef = document) {
    this.document = documentRef;
    this.triage = null;
    this.schedules = new Map();
    this.peers = [];
    this.selectedPeerId = null;
    this.permissions = new Map();
    this.provenance = [];
    this.version = 0;
  }

  getState() {
    return {
      today: new Date().toISOString().slice(0, 10),
      ruleVersion: CLINICAL_RULE_VERSION,
      schemaVersion: SCHEMA_VERSION,
      triage: this.triage ? structuredClone(this.triage) : null,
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

  applyAssessment(profile) {
    const result = this.assess(profile);
    if (!result.ok) return result;
    this.resetLookup();
    this.permissions.clear();
    this.selectedPeerId = null;
    this.triage = result;
    this.version += 1;
    this.record("triage", this.currentOrigin(), "assess_symptoms", result.urgency);
    this.renderTriage();
    this.renderPeers();
    return structuredClone(result);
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
    this.lookup?.abort();
    this.lookup = null;
    this.lookupPeer = null;
    this.schedules.clear();
    this.receipt = null;
    const box = this.document?.querySelector("#lookup-receipt");
    if (box) box.hidden = true;
  }

  get paused() {
    return this.triage && this.triage.urgency !== "routine";
  }

  renderAvailability(card, peer) {
    const el = App.element;
    const schedule = this.schedules.get(peer.id);
    const panel = el("div", "", "schedule");
    const locked = this.paused || peer.trust.status !== "pass" ||
      this.permissions.get(peer.id)?.scope === "denied";
    if (locked) {
      panel.append(el("p", this.paused ? "Demo scheduling paused." : "Lookup blocked. Check clinic access."));
    } else if (schedule?.error) {
      panel.append(el("p", "Could not verify this schedule. No appointment was requested."));
    } else if (schedule) {
      const match = schedule.filter(s => !this.triage || s.department === this.triage.department);
      const label = match.length ? match.length + (match.length === 1 ? " matching slot" : " matching slots") : "No matching slots";
      panel.append(el("strong", label), el("p", "Fixed demo dates · Wuhan time (UTC+8)", "microcopy"));
      for (const slot of match) {
        const line = el("div", "", "slot-row");
        const text = el("span", slot.date + " · " + slot.time);
        text.append(el("small", slot.department.replaceAll("_", " ")));
        line.append(text);
        if (peer.writeEnabled && this.triage && !this.receipt) {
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
    if (this.lookup || this.paused || this.receipt || !knownClinic(peer) ||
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
    dialog.onclose = () => {
      if (dialog.returnValue !== "allow") {
        this.record("cancelled", this.currentOrigin(), action, peer.id + " · nothing sent");
        this.notice("Cancelled. No request sent to " + peer.name + ".");
      }
    };
    allow.onclick = event => {
      event.preventDefault();
      dialog.close("allow");
      if (this.paused || !this.peers.includes(peer) || this.permissions.get(peer.id)?.scope === "denied") return;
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

  renderTriage() {
    if (!this.document) return;
    const box = this.document.querySelector("#triage-result");
    if (!box || !this.triage) return;
    box.classList.remove("empty");
    box.dataset.urgency = this.triage.urgency;
    box.replaceChildren(
      App.element("p", this.triage.urgency, "urgency"),
      App.element("h3", this.triage.departmentLabel),
      App.element("p", this.triage.reason),
      App.element("p", this.triage.disclaimer, "microcopy"),
      App.element("p", `Rule version ${this.triage.ruleVersion}`, "microcopy"),
    );
    if (this.paused) {
      box.append(App.element("strong", "Demo booking paused for this case."));
    } else {
      box.append(App.link("#peers", "Compare clinic schedules ↓", "button primary"));
    }
    box.append(App.link("#top", "Try another case", "another"));
  }

  renderPeers() {
    if (!this.document) return;
    const list = this.document.querySelector("#peer-list");
    if (!list) return;
    list.replaceChildren();
    const summary = this.document.querySelector("#match-summary");
    const schedules = [...this.schedules.values()].filter(Array.isArray);
    const count = schedules.flat().filter(slot => slot.department === this.triage?.department).length;
    for (const button of this.document.querySelectorAll("[data-example], #triage-form button")) button.disabled = Boolean(this.lookup);
    summary.textContent = this.paused ? "Scheduling paused. See your safety result above." :
      this.triage ? this.triage.departmentLabel + " · " + schedules.length + " of " + this.peers.length +
      " clinics checked" + (schedules.length ? " · " + count + (count === 1 ? " matching slot" : " matching slots") : "") :
      "Browse public schedules or run safety routing to match a department.";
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
        App.element("p", peer.writeEnabled ? "Read + booking" : "Read only", "status-chip"),
        App.element("h3", peer.name),
        App.element("p", peer.origin, "origin"),
        trust,
      );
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

  mount() {
    const form = this.document.querySelector("#triage-form");
    const symptoms = form.elements.symptoms;
    const examples = ["Wisdom tooth pain for two days", "最近几天刷牙时牙龈出血", "I have trouble swallowing"];
    for (const button of this.document.querySelectorAll("[data-example]")) {
      button.addEventListener("click", () => {
        if (this.lookup) return;
        form.reset();
        symptoms.setCustomValidity("");
        symptoms.value = examples[Number(button.dataset.example)];
        if (button.dataset.example === "2") form.elements.duration.value = "hours";
        form.requestSubmit();
      });
    }
    form.addEventListener("input", () => {
      symptoms.setCustomValidity("");
      if (!this.triage) return;
      this.triage = null;
      this.resetLookup();
      this.permissions.clear();
      this.selectedPeerId = null;
      this.version++;
      const result = this.document.querySelector("#triage-result");
      result.removeAttribute("data-urgency");
      result.replaceChildren(App.element("h3", "Run safety rules again"), App.element("p", "The case changed. Prior matches and chat grants were cleared."));
      this.renderPeers();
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
      const box = this.document.querySelector("#triage-result");
      box.focus({ preventScroll: true });
      box.scrollIntoView({ block: "center" });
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
