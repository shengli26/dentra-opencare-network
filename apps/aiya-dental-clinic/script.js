export class App {
  static CLINIC = Object.freeze({
    id: "aiya-dental-clinic",
    name: "Aiya Dental Clinic",
    city: "Wuhan",
    timezone: "Asia/Shanghai",
    languages: ["English", "中文"],
    departments: ["oral_surgery", "endodontics", "periodontics"],
    disclaimer: "Developer simulation; no real clinic is contacted.",
  });

  static SLOT_SEED = Object.freeze([
    { id: "AIYA-OS-0109-0930", department: "oral_surgery", date: "2027-01-09", time: "09:30", clinician: "Dr. Lin", status: "available" },
    { id: "AIYA-OS-0109-1430", department: "oral_surgery", date: "2027-01-09", time: "14:30", clinician: "Dr. Lin", status: "available" },
    { id: "AIYA-EN-0109-1030", department: "endodontics", date: "2027-01-09", time: "10:30", clinician: "Dr. Zhou", status: "available" },
    { id: "AIYA-PE-0110-0900", department: "periodontics", date: "2027-01-10", time: "09:00", clinician: "Dr. Chen", status: "available" },
    { id: "AIYA-EN-0110-1500", department: "endodontics", date: "2027-01-10", time: "15:00", clinician: "Dr. Zhou", status: "available" }
  ]);

  constructor(documentRef = null) {
    this.document = documentRef;
    this.slots = App.SLOT_SEED.map((slot) => ({ ...slot }));
    this.appointments = [];
    this.version = 0;
  }

  static slotIds() { return App.SLOT_SEED.map((slot) => slot.id); }

  getState() {
    return {
      clinic: structuredClone(App.CLINIC),
      today: new Date().toISOString().slice(0, 10),
      slots: structuredClone(this.slots),
      latestAppointment: this.appointments.length ? structuredClone(this.appointments.at(-1)) : null,
      version: this.version,
    };
  }

  searchSlots({ department = "", date = "" } = {}) {
    const slots = this.slots.filter((slot) =>
      slot.status === "available"
      && (!department || slot.department === department)
      && (!date || slot.date === date));
    return {
      ok: true,
      clinic: structuredClone(App.CLINIC),
      query: { department, date },
      slots: structuredClone(slots),
      observedAt: new Date().toISOString(),
      note: "Simulated availability. No slot is held by a search.",
    };
  }

  checkAppointment({ slotId, patientName, phone }) {
    const slot = this.slots.find((item) => item.id === slotId);
    if (!slot) return { ok: false, reason: "Choose a slot published by Aiya.", field: "slotId" };
    if (slot.status !== "available") return { ok: false, reason: "That slot is no longer available.", field: "slotId" };
    const name = String(patientName || "").trim();
    if (name.length < 2) return { ok: false, reason: "Enter the visitor's name in the Aiya window.", field: "patientName" };
    const cleanPhone = String(phone || "").trim();
    const digits = cleanPhone.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) return { ok: false, reason: "Enter a phone number with 7 to 15 digits.", field: "phone" };
    return { ok: true, slot: structuredClone(slot), patientName: name, phone: cleanPhone };
  }

  createAppointment(args) {
    const check = this.checkAppointment(args);
    if (!check.ok) return check;
    const slot = this.slots.find((item) => item.id === args.slotId);
    slot.status = "booked";
    const appointment = {
      appointmentId: `AIYA-DEMO-${String(this.appointments.length + 1).padStart(3, "0")}`,
      slot: structuredClone(slot),
      patientName: check.patientName,
      phone: check.phone,
      status: "confirmed",
      createdAt: new Date().toISOString(),
      note: "Developer simulation. No real clinic was contacted.",
    };
    this.appointments.push(appointment);
    this.version += 1;
    this.render();
    return { ok: true, ...structuredClone(appointment) };
  }

  publicAppointmentReceipt(appointment) {
    return {
      ok: true,
      appointmentId: appointment.appointmentId,
      slot: appointment.slot,
      status: appointment.status,
      createdAt: appointment.createdAt,
      note: appointment.note,
    };
  }

  render(filter = {}) {
    if (!this.document) return;
    const result = this.searchSlots(filter);
    const list = this.document.querySelector("#slot-list");
    const select = this.document.querySelector("#booking-slot");
    if (!list || !select) return;
    list.replaceChildren();
    select.replaceChildren();
    for (const slot of result.slots) {
      const card = App.element("article", "", "slot");
      const copy = App.element("div", "");
      copy.append(App.element("h3", `${slot.date} · ${slot.time}`), App.element("p", `${slot.department.replaceAll("_", " ")} · ${slot.clinician}`));
      card.append(copy, App.element("span", "Available", "pill"));
      list.append(card);
      const option = App.element("option", `${slot.date} ${slot.time} · ${slot.department.replaceAll("_", " ")}`);
      option.value = slot.id;
      select.append(option);
    }
    if (!result.slots.length) list.append(App.element("p", "No matching simulated slot."));
    this.document.querySelector("#slot-count").textContent = `${result.slots.length} available`;
  }

  mount() {
    if (!this.document) return;
    const search = this.document.querySelector("#slot-search");
    search?.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(search);
      this.render({ department: data.get("department"), date: data.get("date") });
    });
    const booking = this.document.querySelector("#booking-form");
    booking?.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(booking);
      const args = { slotId: data.get("slotId"), patientName: data.get("patientName"), phone: data.get("phone") };
      const check = this.checkAppointment(args);
      if (!check.ok) {
        this.document.querySelector("#booking-status").textContent = check.reason;
        return;
      }
      const confirmed = window.confirm(`Create simulated appointment for ${check.slot.date} at ${check.slot.time}?`);
      if (!confirmed) return;
      const result = this.createAppointment(args);
      this.document.querySelector("#booking-status").textContent = result.ok
        ? `Created ${result.appointmentId}. This is only a browser simulation.`
        : result.reason;
    });
    this.render();
  }

  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }
}

App.page = typeof document !== "undefined" && document.querySelector("#clinic-app") ? new App(document) : null;
App.page?.mount();
