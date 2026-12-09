import { assessTriage, CLINICAL_RULE_VERSION } from "./shared/clinical-rules/index.js";
import { SCHEMA_VERSION } from "./shared/shared-schemas/index.js";

export class App {
  static PEER_IDS = ["aiya-dental-clinic", "peer-b-readonly-clinic"];

  constructor(documentRef = document) {
    this.document = documentRef;
    this.triage = null;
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
    this.triage = result;
    this.version += 1;
    this.record("triage", this.currentOrigin(), "assess_symptoms", result.urgency);
    this.renderTriage();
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
    if (!App.PEER_IDS.includes(peerId) || !this.peers.some((peer) => peer.id === peerId)) {
      return { ok: false, reason: "Choose a peer returned by the public directory.", field: "peerId" };
    }
    if (this.selectedPeerId === peerId) {
      return { ok: true, selectedPeerId: peerId, unchanged: true, version: this.version };
    }
    this.selectedPeerId = peerId;
    this.version += 1;
    this.record("selection", this.currentOrigin(), "select_peer", peerId);
    this.renderPeers();
    this.renderPermissions();
    return { ok: true, selectedPeerId: peerId, unchanged: false, version: this.version };
  }

  setPermission({ peerId, scope, fields }) {
    if (peerId !== this.selectedPeerId) {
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
    this.permissions.set(peerId, grant);
    this.version += 1;
    this.record("consent", this.currentOrigin(), "set_peer_permission", `${peerId}:${scope}`);
    this.renderPermissions();
    return { ok: true, grant: structuredClone(grant), unchanged: false, version: this.version };
  }

  revokePermission(peerId) {
    const existed = this.permissions.delete(peerId);
    if (!existed) return { ok: false, reason: "This peer has no active grant.", field: "peerId" };
    this.version += 1;
    this.record("consent", this.currentOrigin(), "revoke_peer_permission", `${peerId}:revoked`);
    this.renderPermissions();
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
  }

  renderPeers() {
    if (!this.document) return;
    const list = this.document.querySelector("#peer-list");
    if (!list) return;
    list.replaceChildren();
    if (!this.peers.length) {
      list.append(App.element("p", "Loading the public peer directory…"));
      return;
    }
    for (const peer of this.peers) {
      const card = App.element("article", "", `peer-card${peer.id === this.selectedPeerId ? " selected" : ""}`);
      const capabilities = App.element("ul", "", "capability-list");
      for (const capability of peer.capabilities) capabilities.append(App.element("li", capability));
      const choose = App.element("button", peer.id === this.selectedPeerId ? "Selected" : "Select peer", "button secondary");
      choose.type = "button";
      choose.disabled = peer.trust.status !== "pass";
      choose.addEventListener("click", () => this.selectPeer(peer.id));
      const trust = App.element("div", "", "trust-row");
      trust.append(App.element("span", "", "trust-dot"), App.element("span", peer.trust.status === "pass" ? "Technical checks passed" : "Trust check failed"));
      card.append(
        App.element("p", peer.writeEnabled ? "Read + booking" : "Read only", "status-chip"),
        App.element("h3", peer.name),
        App.element("p", peer.origin, "origin"),
        capabilities,
        trust,
        choose,
      );
      list.append(card);
    }
    const permission = this.document.querySelector("#permission-card");
    const selected = this.peers.find((peer) => peer.id === this.selectedPeerId);
    if (permission) {
      permission.hidden = !selected;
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
    const selectedGrant = this.selectedPeerId ? this.permissions.get(this.selectedPeerId) : null;
    for (const button of this.document.querySelectorAll("[data-scope]")) {
      const active = selectedGrant?.scope === button.dataset.scope;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    const next = this.document.querySelector("#continue-peer");
    const selectedPeer = this.peers.find((peer) => peer.id === this.selectedPeerId);
    if (next) {
      const canContinue = Boolean(selectedPeer && selectedGrant && selectedGrant.scope !== "denied");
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
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const result = this.applyAssessment({
        symptoms: data.get("symptoms"),
        duration: data.get("duration"),
        ageGroup: data.get("ageGroup"),
        temperatureC: data.get("temperatureC") || undefined,
      });
      if (!result.ok) this.document.querySelector("#symptoms").setCustomValidity(result.reason);
      else this.document.querySelector("#symptoms").setCustomValidity("");
    });
    this.document.querySelector("#refresh-peers")?.addEventListener("click", () => this.refreshPeerDirectory());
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
