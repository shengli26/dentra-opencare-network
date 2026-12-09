import { App } from "../script.js";

export class BookingWindow {
  static CALLERS = ["http://127.0.0.1:8080", "https://dentra-opencare-network.xsde2023.workers.dev"];

  static definition() {
    return {
      name: "book_demo_appointment",
      description: "Book one simulated Aiya slot from another agent site. Use a slot id from website_search_slots. A visible Aiya window opens; the visitor types name and phone there, never in the calling chat. Returns only the appointment id, slot and simulated status. No payment or real clinic contact occurs.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: BookingWindow.CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slotId"],
        properties: {
          slotId: { type: "string", enum: App.slotIds(), description: "Available slot id from website_search_slots." },
        },
      },
      execute: (args, context) => BookingWindow.open(args, context),
    };
  }

  static open(args, context) {
    const page = new App(null);
    const slot = page.slots.find((item) => item.id === args.slotId);
    if (!slot || slot.status !== "available") {
      return { ok: false, reason: "That Aiya slot is not available." };
    }
    return new Promise((resolve) => BookingWindow.show({ page, slot, resolve, caller: BookingWindow.hostOf(context?.callerOrigin), done: false }));
  }

  static show(state) {
    document.title = "Confirm appointment · Aiya Dental Clinic";
    document.body.className = "booking-window";
    const main = BookingWindow.element("main", "");
    const intro = BookingWindow.element("section", "", "panel");
    intro.append(
      BookingWindow.element("p", "Cross-site appointment", "eyebrow"),
      BookingWindow.element("h1", "Confirm with Aiya"),
      BookingWindow.element("p", `The assistant on ${state.caller} requested this slot. Enter your details here. The calling chat receives no name or phone number.`),
      BookingWindow.element("p", "Developer simulation: no real clinic is contacted."),
    );
    const slotCard = BookingWindow.element("section", "", "panel");
    slotCard.append(
      BookingWindow.element("h2", `${state.slot.date} · ${state.slot.time}`),
      BookingWindow.element("p", `${state.slot.department.replaceAll("_", " ")} · ${state.slot.clinician}`),
      BookingWindow.element("p", `Slot ID: ${state.slot.id}`),
    );
    const form = BookingWindow.form(state, main);
    main.append(intro, slotCard, form);
    document.body.replaceChildren(main);
    form.elements.patientName.focus();
  }

  static form(state, main) {
    const form = BookingWindow.element("form", "", "panel");
    form.noValidate = true;
    const name = BookingWindow.input("patientName", "text", "name", 80);
    const phone = BookingWindow.input("phone", "tel", "tel", 24);
    const error = BookingWindow.element("p", "", "error");
    error.hidden = true;
    const actions = BookingWindow.element("div", "", "actions");
    const confirm = BookingWindow.element("button", "Create demo appointment");
    confirm.type = "submit";
    const cancel = BookingWindow.element("button", "Cancel", "secondary");
    cancel.type = "button";
    actions.append(confirm, cancel);
    form.append(
      BookingWindow.label("booking-patientName", "Your name"), name,
      BookingWindow.label("booking-phone", "Phone"), phone,
      error,
      actions,
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (state.done) return;
      const result = state.page.createAppointment({
        slotId: state.slot.id,
        patientName: form.elements.patientName.value,
        phone: form.elements.phone.value,
      });
      if (!result.ok) {
        error.textContent = result.reason;
        error.hidden = false;
        form.elements[result.field]?.focus();
        return;
      }
      state.done = true;
      const receipt = state.page.publicAppointmentReceipt(result);
      const complete = BookingWindow.element("section", "", "panel");
      complete.append(
        BookingWindow.element("h2", "Demo appointment created"),
        BookingWindow.element("p", receipt.appointmentId, "number"),
        BookingWindow.element("p", `${receipt.slot.date} at ${receipt.slot.time} · ${receipt.slot.clinician}`),
        BookingWindow.element("p", "This window can now close. The calling chat receives only this public receipt."),
      );
      main.replaceChildren(complete);
      state.resolve(receipt);
    });
    cancel.addEventListener("click", () => {
      if (state.done) return;
      state.done = true;
      main.replaceChildren(BookingWindow.element("p", "Cancelled. No appointment was created.", "panel"));
      state.resolve({ ok: false, reason: "The visitor cancelled in the Aiya window. Nothing was booked." });
    });
    return form;
  }

  static input(name, type, autocomplete, maxLength) {
    const input = document.createElement("input");
    input.id = `booking-${name}`;
    input.name = name;
    input.type = type;
    input.autocomplete = autocomplete;
    input.maxLength = maxLength;
    return input;
  }

  static label(id, text) {
    const label = BookingWindow.element("label", text);
    label.htmlFor = id;
    return label;
  }

  static hostOf(origin) {
    try { return new URL(origin).host; } catch { return "another site"; }
  }

  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }
}
