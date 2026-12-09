import { App } from "../script.js";
import { BookingWindow } from "./booking-window.js";

class BridgeActions {
  static CALLERS = ["http://127.0.0.1:8080", "https://dentra-opencare-network.xsde2023.workers.dev"];

  static registerActions(actions) {
    actions.register(BridgeActions.searchSlotsAction());
    actions.register(BookingWindow.definition());
  }

  static searchSlotsAction() {
    return {
      name: "search_slots",
      description: "Read Aiya's public profile and simulated available slots by department or date. It changes nothing, holds nothing and returns no patient data.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          department: { type: "string", enum: ["oral_surgery", "endodontics", "periodontics"], description: "Department allowed by the visitor." },
          date: { type: "string", format: "date", description: "Exact preferred date, if allowed by the visitor." },
        },
      },
      execute: (args) => new App(null).searchSlots(args),
    };
  }
}

export const registerActions = BridgeActions.registerActions;
