import { App } from "../script.js";

class BridgeActions {
  static CALLERS = ["http://127.0.0.1:8080", "https://dentra-opencare-network.xsde2023.workers.dev"];

  static registerActions(actions) {
    actions.register({
      name: "get_clinic_state",
      description: "Read Harbor Smile's public profile and complete simulated availability. Returns no patient data and changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => new App(null).getState(),
    });
    actions.register({
      name: "search_slots",
      description: "Read Harbor Smile's simulated slots by optional department or date. This peer is read-only and cannot book.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          department: { type: "string", enum: ["oral_surgery", "endodontics", "oral_medicine"], description: "Department allowed by the visitor." },
          date: { type: "string", format: "date", description: "Exact date allowed by the visitor." },
        },
      },
      execute: (args) => new App(null).searchSlots(args),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
