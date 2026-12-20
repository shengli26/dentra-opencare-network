// All entries in this catalog are fictional. There is no network request,
// real waitlist, persistent storage, or inference about an outside clinic.
const samples = {
  pediatric:      ["Family", "家庭", "10 09:30", "13 15:00"],
  orthodontics:   ["Family", "家庭", "11 10:00", "16 13:30"],
  prosthodontics: ["Restorative", "修复", "09 14:30", "14 10:30"],
  implant:        ["Restorative", "修复", "10 15:30", "15 09:00"],
  endodontics:    ["Restorative", "修复", "11 09:00", "13 14:00"],
  periodontics:   ["Gum Care", "牙周", "09 10:30", "14 13:30"],
  oral_medicine:  ["Oral Health", "口腔黏膜", "10 14:00", "18 11:30"],
  oral_surgery:   ["Surgical", "外科", "11 15:00", "12 09:30"],
};

export function nearbySlots(department, extended = false) {
  if (!Object.hasOwn(samples, department)) return [];
  const [name, zhName, ...times] = samples[department];
  return times.slice(0, extended ? 2 : 1).map((time, i) => ({
    department, dateTime: "2027-01-" + time,
    clinic: (i ? "Lakeside " : "Riverside ") + name + " Dental",
    clinicZh: (i ? "湖畔" : "江畔") + zhName + "牙科",
  }));
}

function clinicState(app, peer) {
  const slots = app.schedules.get(peer.id);
  const accessible = peer.trust?.status === "pass" && app.permissions.get(peer.id)?.scope !== "denied";
  const read = accessible && Array.isArray(slots);
  const count = read ? slots.filter(s => s.department === app.triage?.department).length : 0;
  // A real schedule result takes precedence over an out-of-date directory.
  const listed = count > 0 || !Array.isArray(peer.departments) || peer.departments.includes(app.triage?.department);
  return { listed, count, read, blocked: !accessible, failed: Boolean(slots?.error), bookable: count > 0 && peer.writeEnabled };
}

export function searchState(app) {
  if (!app.triage || app.paused) return { kind: "paused" };
  const rows = app.peers.map(peer => clinicState(app, peer));
  const relevant = rows.filter(row => row.listed);
  const checked = rows.filter(row => row.read).length;
  const matches = rows.reduce((n, row) => n + row.count, 0);
  let kind;
  if (!rows.length) kind = "directory";
  else if (rows.some(row => row.bookable)) kind = "available";
  else if (matches) kind = "readonly";
  else if (!relevant.length) kind = "unlisted";
  else if (relevant.every(row => row.read)) kind = "empty";
  else if (relevant.some(row => row.failed || row.blocked)) kind = "unknown";
  else kind = "pending";
  let summary = app.quickDisplay
    ? app.quickDisplay.department + " · 已查 " + checked + "/" + rows.length + " 家诊所" + (checked ? " · 匹配 " + matches + " 个号源" : "")
    : app.triage.departmentLabel + " · " + checked + " of " + rows.length + " clinics checked" +
      (checked ? " · " + matches + (matches === 1 ? " matching slot" : " matching slots") : "");
  if (kind === "unlisted" && !checked) {
    summary = app.quickDisplay
      ? app.quickDisplay.department + " · 已在本地对比 " + rows.length + " 家诊所的科室目录"
      : app.triage.departmentLabel + " · Compared " + rows.length + " clinic profiles locally";
  }
  return { kind, summary, matches, checked };
}

export function clinicSummary(app, peer) {
  const zh = Boolean(app.quickDisplay);
  const row = clinicState(app, peer);
  if (!row.listed) return zh ? "目录中没有这个科室" : "This department is not listed here.";
  if (row.blocked || row.failed) return zh ? "排班未核实" : "Schedule unverified";
  if (!row.read) return zh ? "有此科室，排班待查询" : "Department listed · Schedule not checked";
  if (!row.count) return zh ? "此科室在本期模拟排班内无号" : "No openings for this department on Jan 9–11.";
  return zh ? "有匹配号源" : "Department match";
}

export function renderServices(app, card, peer) {
  const el = app.constructor.element;
  const zh = Boolean(app.quickDisplay);
  const services = {
    oral_surgery: zh ? "口腔颌面外科" : "Oral surgery",
    endodontics: zh ? "牙体牙髓科" : "Endodontics",
    periodontics: zh ? "牙周科" : "Periodontics",
    oral_medicine: zh ? "口腔黏膜科" : "Oral medicine",
  };
  const list = el("ul", "", "capability-list");
  list.setAttribute("aria-label", zh ? "诊所科室" : "Listed departments");
  for (const dept of peer.departments ?? []) {
    const selected = !app.paused && app.triage?.department === dept;
    list.append(el("li", (selected ? "✓ " : "") + (services[dept] ?? dept), selected ? "selected" : ""));
  }
  card.append(list);
  if (!app.paused && app.triage && !app.schedules.has(peer.id)) {
    card.append(el("p", clinicSummary(app, peer), "service-note"));
  }
}

const explanations = {
  unlisted: ["Neither clinic lists this department.", "两家诊所的目录都未列出这个科室。"],
  empty: ["Clinics listing this department returned no openings for Jan 9–11.", "开设此科室的诊所在 1 月 9 至 11 日的模拟排班中没有匹配号源。"],
  unknown: ["Availability is unverified. Check access or retry the clinic below.", "暂时无法确认余号，请检查授权或在下方重试。"],
  readonly: ["The matches so far are at a read-only clinic. Check other clinics or explore local options.", "目前匹配到的诊所仅提供排班查询。可继续查询其他诊所或查看本地模拟选项。"],
  directory: ["Waiting for the clinic directory. If it fails, try Refresh directory.", "正在等待诊所目录，若加载失败请重试刷新。"],
};

export function showAlternatives(app, kind) {
  return Boolean(app.triage && !app.paused && !app.receipt &&
    (explanations[kind] || app.localSearch.view || app.localSearch.hold || app.waitlist));
}

// Only the current case can act on a visible alternative. A pending clinic
// request, safety warning, or confirmed appointment always takes precedence.
export function localAction(app, action, value, epoch) {
  if (epoch !== app.caseEpoch || app.lookup || !showAlternatives(app, searchState(app).kind)) return false;
  const local = app.localSearch;
  const department = app.triage.department;
  if (local.hold && action !== "release") return false;
  switch (action) {
    case "waitlist":
      if (app.waitlist) return false;
      local.view = "waitlist";
      break;
    case "join":
      if (app.waitlist || local.view !== "waitlist" || !["any", "am", "pm"].includes(value)) return false;
      app.waitlist = { department, preference: value, reference: "WL-" + crypto.randomUUID().slice(0, 8).toUpperCase() };
      local.view = null;
      break;
    case "leave":
      if (!app.waitlist) return false;
      app.waitlist = null;
      break;
    case "nearby":
      local.view = "nearby";
      break;
    case "extend":
      if (local.view !== "nearby") return false;
      local.wide = !local.wide;
      break;
    case "hold": {
      if (local.view !== "nearby") return false;
      const slot = nearbySlots(department, local.wide).find(s => s.dateTime === value);
      if (!slot) return false;
      local.hold = slot;
      app.waitlist = null;
      break;
    }
    case "release":
      if (!local.hold) return false;
      local.hold = null;
      break;
    case "close":
      local.view = null;
      local.wide = false;
      break;
    default: return false;
  }
  app.version++;
  app.record("local demo", app.currentOrigin(), "access_options", action + " · no request sent");
  return true;
}

export function renderAlternatives(app, state) {
  const panel = app.document.querySelector("#alternatives");
  const local = app.localSearch;
  const entry = app.waitlist;
  const explanation = explanations[state.kind];
  panel.replaceChildren();
  panel.hidden = !showAlternatives(app, state.kind);
  if (panel.hidden) return;

  const zh = Boolean(app.quickDisplay);
  panel.lang = zh ? "zh-Hans" : "en";
  const t = (en, cn) => zh ? cn : en;
  const el = app.constructor.element;
  const department = app.quickDisplay?.department ?? app.triage.departmentLabel;
  const epoch = app.caseEpoch;
  const button = (action, label, style = "secondary", value = null) => {
    const control = el("button", label, "button " + style);
    control.type = "button";
    control.dataset.local = action;
    control.disabled = Boolean(app.lookup);
    control.onclick = () => {
      if (!control.isConnected || !localAction(app, action, typeof value === "function" ? value() : value, epoch)) return;
      app.renderPeers();
      const target = panel.hidden ? app.document.querySelector("#peers-heading") : panel;
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest" });
    };
    return control;
  };
  const title = el("h3", explanation ? explanation[zh ? 1 : 0] : t("Your local options", "本地模拟选择"));
  title.id = "options-heading";
  panel.append(el("p", t("More options · Local simulation", "更多选择 · 本地模拟"), "eyebrow"), title,
    el("p", t("Keep the same department. Nothing is sent to a clinic. Changing the case or reloading clears these choices.",
      "保留同一科室，仅在当前页面模拟，不联系诊所。更改病例或刷新页面后清除。"), "option-note"));
  const slotLabel = slot => (zh ? slot.clinicZh : slot.clinic) + " · " + slot.dateTime.replaceAll("-", "‑").replace(" ", " ");
  if (local.hold) {
    const held = el("div", "", "local-row");
    const info = el("div");
    info.append(el("strong", t("Demo hold · ", "模拟留号 · ") + department),
      el("p", slotLabel(local.hold)), el("small", t("No real appointment was made.", "未产生真实预约。")));
    held.append(info, button("release", t("Release hold", "取消留号")));
    panel.append(held);
    return;
  }

  const times = { any: t("Any time", "时间不限"), am: t("Morning", "上午"), pm: t("Afternoon", "下午") };
  if (entry) {
    const row = el("div", "", "local-row");
    const info = el("div");
    info.append(el("strong", t("On demo waitlist · ", "已加入模拟候补 · ") + entry.reference),
      el("p", department + " · " + times[entry.preference]),
      el("small", t("No booking or notification. A demo hold replaces this entry.", "未预约，不会发送通知。模拟留号后将自动退出候补。")));
    row.append(info, button("leave", t("Leave waitlist", "取消候补")));
    panel.append(row);
  }
  const actions = el("div", "", "options-actions");
  if (local.view === "waitlist") {
    const label = el("label", t("Preferred time", "时段偏好"));
    const select = el("select");
    select.id = "waitlist-preference";
    for (const [id, name] of Object.entries(times)) {
      const option = el("option", name);
      option.value = id;
      select.append(option);
    }
    label.append(select);
    panel.append(el("p", department + t(" · Demo waitlist only. No booking or notifications.", " · 仅为模拟候补，不会预约或发送通知。"), "option-caption"));
    actions.append(label, button("join", t("Join demo waitlist", "确认模拟候补"), "primary", () => select.value),
      button("close", t("Cancel", "取消")));
  } else {
    if (local.view === "nearby") {
      const slots = nearbySlots(app.triage.department, local.wide);
      const range = local.wide ? t("Jan 9–18, 2027", "2027 年 1 月 9–18 日") : t("Jan 9–11, 2027", "2027 年 1 月 9–11 日");
      panel.append(el("p", department + " · " + range + t(" · Fictional clinics, Wuhan time", " · 虚构诊所，武汉时间"), "option-caption"));
      for (const slot of slots) {
        const row = el("div", "", "local-row");
        row.append(el("strong", slotLabel(slot)), button("hold", t("Hold demo slot", "模拟留号"), "primary", slot.dateTime));
        panel.append(row);
      }
      if (!slots.length) panel.append(el("p", t("No local samples for this department.", "此科室暂无本地示例。")));
      actions.append(button("extend", local.wide ? t("Back to Jan 9–11", "仅看 1 月 9–11 日") : t("Extend to Jan 18", "扩大到 1 月 18 日")));
      actions.append(button("close", t("Close results", "收起结果")));
    } else {
      actions.append(button("nearby", t("Search nearby demo clinics", "扩大查询至附近模拟诊所"), "primary"));
    }
    if (!entry) actions.append(button("waitlist", t("Try demo waitlist", "模拟候补")));
  }
  panel.append(actions);
}
