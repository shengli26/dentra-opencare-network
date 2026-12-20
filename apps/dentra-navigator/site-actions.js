import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getCareStateAction());
    actions.register(SiteActions.assessSymptomsAction());
    actions.register(SiteActions.discoverPeersAction());
    actions.register(SiteActions.selectPeerAction());
    actions.register(SiteActions.setPermissionAction());
    actions.register(SiteActions.revokePermissionAction());
  }

  static getCareStateAction() {
    return {
      name: "get_care_state",
      description: "Read the current triage result, public peers, selected peer, permissions, provenance and version. Call it before answering about current page state and again in each turn that depends on it.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static assessSymptomsAction() {
    return {
      name: "assess_symptoms",
      description: "Use the visitor's new symptoms to update safety routing on this page before suggesting a clinic. Changed inputs reset prior matches, waitlist, receipt and permissions. Rechecking the same case preserves them. Pass the original wording including negations. Report possible danger even when duration or age is unknown. It does not diagnose or contact clinics. If urgency is not routine, stop scheduling and show the warning. Use get_care_state to review an existing result.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["symptoms"],
        properties: {
          symptoms: { type: "string", minLength: 2, maxLength: 800, description: "The visitor's symptom description." },
          duration: { type: "string", enum: ["hours", "days", "weeks", "months"], description: "How long the symptom has been present." },
          ageGroup: { type: "string", enum: ["child", "adult", "older_adult"], description: "The visitor's age group." },
          temperatureC: { type: "number", minimum: 34, maximum: 43, description: "Temperature in Celsius, only if the visitor gave it." },
        },
      },
      execute: (args) => App.page.applyChatAssessment(args),
    };
  }

  static discoverPeersAction() {
    return {
      name: "discover_peers",
      description: "Read the public peer directory and technical trust checks. It sends no symptom, identity or permission data. Call it before comparing clinic agents.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.readPeerDirectory(),
    };
  }

  static selectPeerAction() {
    return {
      name: "select_peer",
      description: "Call only when the visitor explicitly chooses one peer returned by website_discover_peers. This changes only the visible selection and is reversible. It does not contact the peer.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["peerId"],
        properties: { peerId: { type: "string", enum: App.PEER_IDS, description: "Peer id from website_discover_peers." } },
      },
      execute: ({ peerId }) => App.page.selectPeer(peerId),
    };
  }

  static setPermissionAction() {
    return {
      name: "set_peer_permission",
      description: "Call only when the visitor asks to allow or deny the selected peer. Stores a local grant for minimal routing fields. It does not contact the peer. Cross-site chat requests have a separate runtime consent check.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["peerId", "scope", "fields"],
        properties: {
          peerId: { type: "string", enum: App.PEER_IDS, description: "The already selected peer." },
          scope: { type: "string", enum: ["once", "session", "denied"], description: "The visitor's choice." },
          fields: {
            type: "array",
            maxItems: 4,
            items: { type: "string", enum: ["department", "urgency", "preferredDate", "language"] },
            description: "Only routing fields the visitor chose. Never identity data.",
          },
        },
      },
      execute: (args) => App.page.setPermission(args),
    };
  }

  static revokePermissionAction() {
    return {
      name: "revoke_peer_permission",
      description: "Call only when the visitor asks to revoke a local peer grant. Obtain fresh permission before any further request to this peer.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["peerId"],
        properties: { peerId: { type: "string", enum: App.PEER_IDS, description: "Peer whose local grant should be removed." } },
      },
      execute: ({ peerId }) => App.page.revokePermission(peerId),
    };
  }
}

export const registerActions = SiteActions.registerActions;
