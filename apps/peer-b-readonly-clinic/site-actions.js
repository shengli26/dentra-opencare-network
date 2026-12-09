import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_clinic_state",
      description: "Read Harbor Smile's public clinic profile and all simulated slots. It returns no patient data and changes nothing.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });
    actions.register({
      name: "search_slots",
      description: "Read Harbor Smile's simulated available slots by optional department or date. Changes nothing. This peer has no booking action.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          department: { type: "string", enum: ["oral_surgery", "endodontics", "oral_medicine"], description: "Department, only if specified." },
          date: { type: "string", format: "date", description: "Exact date, only if specified." },
        },
      },
      execute: (args) => App.page.searchSlots(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
