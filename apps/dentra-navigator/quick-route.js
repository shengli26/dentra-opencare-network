import { assessSignals, emergencyChoice } from "./shared/clinical-rules/index.js";

// Demo navigation only. The questions distinguish signs described in the NHS
// emergency guidance and the AAE tooth pain guide. The routing is unvalidated.
// https://www.nhs.uk/nhs-services/dentists/how-to-find-an-nhs-dentist-in-an-emergency/
// https://www.nhs.uk/symptoms/toothache/
// https://www.nhs.uk/conditions/gum-disease/
// https://www.nhs.uk/conditions/mouth-cancer/symptoms/
// https://www.aae.org/patients/dental-symptoms/tooth-pain/
const questions = [
  {
    title: ["Where is the concern and what can you see?", "不适的部位、范围和外观是什么？"],
    choices: [
      ["single", "One tooth · no visible change", "单颗牙，外观无明显变化"],
      ["spot", "One tooth · dark pit or chip", "单颗牙，有黑洞或缺角"],
      ["multiple", "Several teeth or a whole side", "多颗牙或一侧牙齿"],
      ["wisdom", "Back of jaw · wisdom tooth", "后牙区，智齿附近"],
      ["gums", "Red or receding gums", "牙龈发红或退缩"],
      ["patch", "Mouth sore or red/white patch", "口内溃疡或红白斑"],
      ["child", "Child’s teeth or baby teeth", "儿童牙齿或乳牙"],
      ["braces", "Crowding or braces", "牙列拥挤或牙套"],
      ["replacement", "Missing tooth, crown or denture", "缺牙、牙冠或义齿"],
      ["implant", "Implant site or consultation", "种植区或种植咨询"],
      ["checkup", "No symptoms · checkup", "无明显症状，常规检查"],
      ["unknown", "No clear location or unsure", "位置不明或不确定"],
    ],
  },
  {
    title: ["What triggers the pain and how long does it last?", "什么会诱发疼痛，疼痛性质和持续时间如何？"],
    choices: [
      ["cold", "Cold triggers pain", "遇冷痛"],
      ["heat", "Heat triggers pain", "遇热痛"],
      ["touch", "Tender to touch", "触碰痛"],
      ["bite", "Sharp pain on biting", "咬合时刺痛"],
      ["seconds", "Fades in seconds", "几秒内消退"],
      ["lingers", "Lingers over 30 seconds", "刺激停止后仍痛超过 30 秒"],
      ["spontaneous", "Throbs without a trigger", "无刺激时也有跳痛"],
      ["severe", "Severe or keeps me awake", "剧痛或痛醒"],
      ["hours", "Started today", "今天开始"],
      ["days", "For several days", "已持续数天"],
      ["weeks", "For weeks or longer", "已持续数周或更久"],
      ["painless", "No pain", "没有疼痛"],
      ["uncertain", "Not sure", "不确定"],
    ],
  },
  {
    title: ["Any bleeding or other warning signs?", "是否有出血或其他警示症状？"],
    choices: [
      ["airway", "Trouble breathing or swallowing", "呼吸或吞咽困难"],
      ["bleeding", "Bleeding that won’t stop", "出血不止"],
      ["spreading", "Rapid swelling or swollen eye/neck area", "肿胀快速扩大或眼周、颈部肿胀"],
      ["trauma", "Major face or jaw injury", "面部或颌部严重外伤"],
      ["fever", "Fever or facial swelling", "发热或面部肿胀"],
      ["injury", "New dental injury or knocked-out tooth", "刚发生牙外伤或牙齿脱落"],
      ["brush", "Gums bleed when brushing", "刷牙时牙龈出血"],
      ["unprovoked", "Bleeding without a trigger", "自发出血"],
      ["clear", "No bleeding or warning signs", "无出血或上述警示症状"],
      ["unsure", "Not sure about warning signs", "不确定是否有警示症状"],
    ],
  },
];

const chineseDepartments = {
  emergency: "急诊评估", pediatric: "儿童口腔科", oral_surgery: "口腔颌面外科",
  orthodontics: "口腔正畸科", periodontics: "牙周科", endodontics: "牙体牙髓科",
  prosthodontics: "口腔修复科", implant: "口腔种植科", oral_medicine: "口腔黏膜科",
};

const reasonsZh = {
  pediatric: "儿童口腔科可评估儿童牙齿和口腔发育情况。",
  oral_surgery: "口腔颌面外科可评估智齿和颌部问题。",
  orthodontics: "口腔正畸科可评估牙齿排列和矫治器相关问题。",
  periodontics: "牙周科可评估牙龈及牙周支持组织。",
  endodontics: "牙体牙髓科可评估牙痛、牙敏感或牙齿缺损。",
  prosthodontics: "口腔修复科可评估缺牙、牙冠和义齿相关问题。",
  implant: "口腔种植科可评估种植区域及种植需求。",
  oral_medicine: "口腔黏膜科可评估口内溃疡、斑块等口腔问题。",
};

function explainZh(result, selected) {
  if (result.urgency === "emergency") return "存在急症警示信号。若为真实情况，请立即寻求急救，不要等待预约。";
  if (result.needsClarification) return "需要确认当前是否存在危险信号。如确实存在，请立即寻求急救。";
  if (result.urgency === "urgent") return "请尽快寻求专业评估，不要等待模拟号源。";
  if (result.department === "oral_medicine" && selected.has("checkup")) return "本演示将常规检查归入一般口腔评估。";
  if (result.department === "oral_medicine" && selected.has("unknown")) return "位置不明确，建议先寻求专业评估。";
  return reasonsZh[result.department];
}

export function assessQuickRoute(ids, lang = "en", answer) {
  const selected = new Set(ids);
  const groups = questions.map(q => q.choices.filter(([id]) => selected.has(id)));
  if (![...selected].some(emergencyChoice) && groups.some(group => !group.length)) return { ok: false };
  const result = assessSignals(selected, answer);
  const zh = lang === "zh";
  result.quickSummary = groups.flat().map(option => option[zh ? 2 : 1]).join(zh ? "、" : " · ");
  if (zh) {
    result.quickDisplay = {
      department: chineseDepartments[result.department],
      urgency: { emergency: "紧急", urgent: "尽快评估", routine: "常规" }[result.urgency],
      reason: explainZh(result, selected),
      disclaimer: "仅供模拟分诊，不能用于诊断或实际医疗决策。",
    };
  }
  return result;
}

const singles = [["unknown", "checkup"], ["painless", "uncertain"], ["clear", "unsure"]];
const overallDuration = ["hours", "days", "weeks"];
const opposites = [["single", "spot", "multiple"], ["seconds", "lingers"], overallDuration];

export function toggleQuickChoice(selected, step, id) {
  const next = new Set(selected);
  if (next.delete(id)) return next;
  const isDuration = key => overallDuration.includes(key);
  if (singles[step].includes(id)) {
    return new Set([...next].filter(isDuration).concat(id));
  }
  if (!isDuration(id)) for (const other of singles[step]) next.delete(other);
  for (const group of opposites) {
    if (group.includes(id)) for (const other of group) next.delete(other);
  }
  next.add(id);
  return next;
}

export function mountQuickRoute(container, { onChange, onResult, onLanguage }) {
  const doc = container.ownerDocument;
  const el = (tag, cls, label) => {
    const node = doc.createElement(tag);
    node.className = cls;
    if (label) node.textContent = label;
    return node;
  };
  const action = (label, cls, handler) => {
    const button = el("button", cls, label);
    button.type = "button";
    button.onclick = handler;
    return button;
  };
  let zh = false;
  let step = 0;
  let answers;
  let stopped;
  let accepted;
  const text = (en, cn) => zh ? cn : en;
  const choices = () => answers.flatMap(group => [...group]);
  const edit = () => {
    accepted = false;
    onChange();
  };
  const reset = () => {
    answers = questions.map(() => new Set());
    step = 0;
    stopped = false;
    accepted = false;
    draw();
  };
  const submit = () => {
    const result = onResult(choices(), zh ? "zh" : "en");
    if (!result.ok) return;
    accepted = true;
    stopped = result.urgency === "emergency";
    if (stopped) draw();
  };

  function draw(focus = false) {
    const panel = el("div", "quick-panel card");
    panel.lang = zh ? "zh-Hans" : "en";
    const top = el("div", "quick-top");
    const number = text(`Question ${step + 1} of 3`, `第 ${step + 1} 题，共 3 题`);
    const switchLang = action(text("中文", "English"), "quick-lang", () => {
      zh = !zh;
      draw(true);
      if (accepted) onLanguage?.(choices(), zh ? "zh" : "en");
    });
    switchLang.lang = zh ? "en" : "zh-Hans";
    top.append(el("span", "quick-count", number), switchLang);
    const bars = el("div", "quick-meter");
    for (let i = 0; i < 3; i++) bars.append(el("span", i <= step ? "filled" : ""));
    const q = questions[step];
    const heading = el("h3", "quick-heading", q.title[zh ? 1 : 0]);
    heading.tabIndex = -1;
    heading.id = "quick-question";
    const help = el("p", "quick-help", text("Choose all that apply to this fictional case.",
      "可多选，仅使用虚构案例。"));
    const grid = el("div", "quick-grid");
    grid.setAttribute("role", "group");
    grid.setAttribute("aria-labelledby", heading.id);
    const footer = el("div", "quick-footer");
    const restart = action(text("Start over", "重新填写"), "quick-link", () => {
      edit();
      reset();
      container.querySelector(".quick-heading").focus();
    });
    if (step && !stopped) {
      footer.append(action(text("Back", "上一步"), "button secondary", () => {
        step--;
        draw(true);
      }));
    }
    footer.append(restart);
    const next = action(step < 2 ? text("Next →", "下一步 →") : text("Show route", "查看分诊"), "button primary", () => {
      if (step === 2) submit();
      else {
        step++;
        draw(true);
      }
    });
    next.dataset.quickNext = "";
    next.disabled = !answers[step].size;
    if (!stopped) footer.append(next);
    panel.append(top, bars, heading);
    if (stopped) {
      panel.append(el("p", "quick-stop", text("Emergency warning. Seek emergency care now for real symptoms.",
        "紧急警示。若为真实症状，请立即寻求急救。")));
    } else {
      for (const [id, en, cn] of q.choices) {
        const label = el("label", "quick-choice");
        const box = el("input", "");
        box.type = "checkbox";
        box.dataset.quickChoice = id;
        box.autocomplete = "off";
        box.checked = answers[step].has(id);
        if (emergencyChoice(id)) label.classList.add("quick-danger");
        box.onchange = () => {
          edit();
          answers[step] = toggleQuickChoice(answers[step], step, id);
          for (const input of grid.querySelectorAll("input")) input.checked = answers[step].has(input.dataset.quickChoice);
          next.disabled = !answers[step].size;
          if (emergencyChoice(id) && box.checked) submit();
        };
        label.append(box, el("span", "", text(en, cn)));
        grid.append(label);
      }
      panel.append(help, grid);
    }
    panel.append(footer);
    container.replaceChildren(panel);
    if (focus) {
      heading.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "start" });
    }
  }
  reset();
  return { reset };
}
