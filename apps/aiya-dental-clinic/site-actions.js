import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register({
      name: "get_clinic_state",
      description: "Read Aiya's public clinic profile, all simulated slots, the current visitor's latest demo appointment and page version. Call it before answering about the clinic or current page state.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    });
    actions.register({
      name: "search_slots",
      description: "Read simulated available slots. Filter by department or date if the visitor gave them. Changes nothing and does not hold a slot.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          department: { type: "string", enum: ["oral_surgery", "endodontics", "periodontics"], description: "Dental department, only if specified." },
          date: { type: "string", format: "date", description: "Exact date, only if specified." },
        },
      },
      execute: (args) => App.page.searchSlots(args),
    });
    actions.register({
      name: "create_demo_appointment",
      description: "Create one simulated appointment on this Aiya page. First call website_search_slots in the same turn, ask for name and phone, then pass a returned slot id. The browser asks the visitor to confirm. No payment or real clinic contact occurs.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slotId", "patientName", "phone"],
        properties: {
          slotId: { type: "string", enum: App.slotIds(), description: "Available slot id from website_search_slots in this turn." },
          patientName: { type: "string", minLength: 2, maxLength: 80, description: "Name the visitor gave to Aiya." },
          phone: { type: "string", minLength: 7, maxLength: 24, description: "Phone number the visitor gave to Aiya." },
        },
      },
      execute: (args) => App.page.createAppointment(args),
    });
  }
}

export const registerActions = SiteActions.registerActions;
