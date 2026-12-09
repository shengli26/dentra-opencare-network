export class App {
  static CLINIC = Object.freeze({
    id: "peer-b-readonly-clinic",
    name: "Harbor Smile Dental",
    city: "Wuhan",
    timezone: "Asia/Shanghai",
    languages: ["English", "中文"],
    departments: ["oral_surgery", "endodontics", "oral_medicine"],
    writeEnabled: false,
    disclaimer: "Developer simulation; public read-only data.",
  });

  static SLOTS = Object.freeze([
    { id: "HARBOR-OS-0109-1100", department: "oral_surgery", date: "2027-01-09", time: "11:00", clinician: "Dr. Wu", status: "available" },
    { id: "HARBOR-EN-0110-1000", department: "endodontics", date: "2027-01-10", time: "10:00", clinician: "Dr. Tang", status: "available" },
    { id: "HARBOR-OM-0110-1530", department: "oral_medicine", date: "2027-01-10", time: "15:30", clinician: "Dr. He", status: "available" },
    { id: "HARBOR-OS-0111-0900", department: "oral_surgery", date: "2027-01-11", time: "09:00", clinician: "Dr. Wu", status: "available" }
  ]);

  constructor(documentRef = null) { this.document = documentRef; }

  getState() {
    return {
      clinic: structuredClone(App.CLINIC),
      slots: structuredClone(App.SLOTS),
      today: new Date().toISOString().slice(0, 10),
      limits: ["No booking action", "No patient identity fields", "No real clinical service"],
    };
  }

  searchSlots({ department = "", date = "" } = {}) {
    const slots = App.SLOTS.filter((slot) => (!department || slot.department === department) && (!date || slot.date === date));
    return {
      ok: true,
      clinic: structuredClone(App.CLINIC),
      query: { department, date },
      slots: structuredClone(slots),
      observedAt: new Date().toISOString(),
      note: "Read-only simulated availability. This peer cannot book.",
    };
  }

  render(filter = {}) {
    if (!this.document) return;
    const result = this.searchSlots(filter);
    const list = this.document.querySelector("#slot-list");
    list.replaceChildren();
    for (const slot of result.slots) {
      const card = App.element("article", "", "slot");
      const copy = App.element("div", "");
      copy.append(App.element("h3", `${slot.date} · ${slot.time}`), App.element("p", `${slot.department.replaceAll("_", " ")} · ${slot.clinician}`));
      card.append(copy, App.element("span", "Public read", "badge"));
      list.append(card);
    }
    if (!result.slots.length) list.append(App.element("p", "No matching simulated slot."));
    this.document.querySelector("#slot-count").textContent = `${result.slots.length} results`;
  }

  mount() {
    const form = this.document?.querySelector("#slot-search");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      this.render({ department: data.get("department"), date: data.get("date") });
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
