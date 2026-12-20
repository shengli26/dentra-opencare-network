export const CLINICAL_RULE_VERSION = "2026-12-20.2";

export const DEPARTMENTS = Object.freeze({
  emergency: "Emergency dental assessment",
  oral_surgery: "Oral and maxillofacial surgery",
  endodontics: "Endodontics / restorative dentistry",
  periodontics: "Periodontics",
  prosthodontics: "Prosthodontics",
  orthodontics: "Orthodontics",
  pediatric: "Pediatric dentistry",
  implant: "Implant dentistry",
  oral_medicine: "Oral medicine",
});

// Simulation only. These heuristics are not a validated medical classifier.
// Reference signs for review:
// https://www.nhs.uk/nhs-services/dentists/how-to-find-an-nhs-dentist-in-an-emergency/
// https://www.nhs.uk/symptoms/toothache/
// https://www.aae.org/patients/dental-symptoms/tooth-pain/
const emergencies = [
  ["airway", "airway_or_swallowing", "Breathing or swallowing may be affected."],
  ["spreading", "spreading_swelling", "Rapid swelling or swelling near the eye or neck was reported."],
  ["bleeding", "uncontrolled_bleeding", "Bleeding that will not stop was reported."],
  ["trauma", "major_trauma", "A serious injury was reported."],
];
export function emergencyChoice(id) {
  return emergencies.some(([choice]) => choice === id);
}

const reasons = {
  pediatric: "Pediatric dentists assess children’s teeth and oral development.",
  oral_surgery: "Oral surgeons assess wisdom teeth and jaw concerns.",
  orthodontics: "Orthodontists assess tooth alignment and braces.",
  periodontics: "Periodontists assess the gums and tissues that support teeth.",
  endodontics: "This team assesses tooth pain, sensitivity and visible tooth damage.",
  prosthodontics: "Prosthodontists assess missing teeth, crowns and dentures.",
  implant: "The implant team assesses implant sites and replacement options.",
  oral_medicine: "Oral medicine covers mouth sores, patches and broader oral concerns.",
};

function departmentFor(has) {
  if (has("child")) return "pediatric";
  if (has("wisdom")) return "oral_surgery";
  if (has("patch")) return "oral_medicine";
  if (has("implant")) return "implant";
  if (has("spot", "cold", "heat", "bite")) return "endodontics";
  if (has("gums", "brush", "unprovoked")) return "periodontics";
  if (has("replacement")) return "prosthodontics";
  if (has("braces")) return "orthodontics";
  if (has("single", "multiple", "touch", "spontaneous", "lingers", "severe", "injury")) return "endodontics";
  return "oral_medicine";
}

// The supported inputs share one decision order. A follow-up answer resolves
// uncertainty only. It cannot override a separately identified danger sign.
export function assessSignals(ids, answer) {
  const cues = new Set(ids);
  const has = (...keys) => keys.some(key => cues.has(key));
  const flags = emergencies.filter(([key]) => has(key));
  const redFlags = flags.map(([, code]) => code);
  let department = departmentFor(has);
  let reason = reasons[department];
  let urgency = "routine";
  let needsClarification = false;
  if (flags.length || (has("unsure") && answer === "yes")) {
    department = "emergency";
    urgency = "emergency";
    const sign = flags[0]?.[2] ?? "A current emergency warning sign was reported.";
    reason = sign + " Seek emergency medical care now for real symptoms. Do not wait for a booking.";
    if (!flags.length) redFlags.push("current_warning_confirmed");
  } else if (has("unsure") && answer !== "no") {
    urgency = "urgent";
    needsClarification = answer !== "unsure";
    reason = needsClarification
      ? "A current warning sign is unclear. If one is present, seek emergency care now."
      : "A warning sign cannot be ruled out. Seek urgent professional assessment. Do not wait for a demo slot.";
  } else if (has("injury", "fever", "unprovoked", "severe", "lingers", "spontaneous", "postExtractionBleeding")) {
    urgency = "urgent";
    reason = "The reported signs call for urgent dental assessment. Do not wait for a demo slot.";
  } else if (has("weeks") && has("patch")) {
    urgency = "urgent";
    reason = "A persistent mouth sore or patch needs prompt professional assessment.";
  } else if (department === "oral_medicine" && has("checkup")) {
    reason = "For a checkup, this demo uses a broad oral assessment as the starting point.";
  } else if (department === "oral_medicine" && !has("patch")) {
    reason = "The location is unclear. This is a broad starting point for assessment.";
  }
  return {
    ok: true, urgency, department, departmentLabel: DEPARTMENTS[department], reason,
    redFlags, needsClarification, ruleVersion: CLINICAL_RULE_VERSION,
    disclaimer: "Simulated routing only. This is not a diagnosis or treatment recommendation.",
  };
}

// Match individual mentions. Keep the scope of a negation local, especially
// when a second sign follows a contrast ("no fever but I cannot swallow").
const dangerPhrases = {
  airway: [
    /\b(?:(?:a )?hard time (?:breathing|swallowing)|(?:breathing|swallowing) problems?|(?:my |the )?throat (?:is |feels like it is )?closing(?: up)?)\b/g,
    /\b(?:trouble|difficult(?:y|ies)|problems?|struggling) (?:with |in )?(?:breathing|swallowing)\b/g,
    /\b(?:can ?not|can't|cant|unable to|(?:hard|difficult) (?:for me )?to|struggl(?:e|ing) to|can (?:barely|hardly)|not able to) (?:even )?(?:breathe|swallow|catch my breath)\b/g,
    /\b(?:breathing|swallowing) (?:has become |is |feels )?(?:very |really )?(?:hard|difficult|impossible)\b|\b(?:shortness of breath|short of breath|gasping for (?:air|breath)|choking)\b/g,
    /(?:呼吸|吞咽|咽口水|吞口水|喘气)(?:都)?(?:很|有点|非常|越来越|比较|好)?(?:困难|费劲|不了|不畅|吃力|艰难|困难了)|(?:无法|不能|难以|没法|很难)(?:呼吸|吞咽|咽下|吞下|喘气)|(?:吞|咽|吞咽)不(?:下|了|动|进去)|喘不(?:过来?|上来?|了)气|透不过气|气喘不上来|呼吸不来|上不来气/g,
  ],
  bleeding: [
    /\b(?:(?:can't|cannot|cant|unable to) get it to stop bleeding|blood (?:is )?(?:pouring|gushing) (?:out|from))\b/g,
    /(?:没有|没能|没|未能|未)止住(?:血|出血)|血(?:一直|还在)?流(?:个)?不停/g,
    /\b(?:uncontrolled|uncontrollable|nonstop|non-stop|heavy|profuse) (?:oral |mouth )?bleeding\b|\bbleeding (?:very )?(?:heavily|profusely|nonstop|non-stop)\b/g,
    /\b(?:bleeding|blood) (?:that |just |still )*(?:won't|wont|will not|doesn't|does not|can't|cannot|isn't|is not|hasn't|has not|never) (?:stop(?:ped|ping)?|let up)\b/g,
    /\b(?:won't|will not|can't|cannot|cant|unable to|can't get|cannot get|can't seem to) (?:stop (?:the |my |this )?(?:bleeding|blood)|(?:the |my )?(?:bleeding|blood) to stop)\b/g,
    /(?:出血|流血|流着血|血流|流血了)(?:一直|总是|还在|怎么也|怎么都|不管怎样)?(?:不止|不停|止不住|停不下来|停不了|止不了)|(?:止|停)不住(?:血|出血)|(?:大[量口]出血|大出血|出血量很大|血流如注|止血不住)/g,
  ],
  spreading: [
    /\bswelling (?:up )?(?:very |really )?(?:fast|quickly|rapidly)\b/g,
    /\b(?:(?:rapid(?:ly)?|quickly|fast|spreading|rapidly spreading) (?:facial )?swelling|swelling (?:is |has been )?(?:rapidly|quickly|fast|spreading|growing fast|getting worse quickly))\b/g,
    /\b(?:(?:eye|neck|throat|eyelid) swelling|swollen (?:eye|neck|throat|eyelid)|(?:neck|eye|eyelid|throat) (?:is |has |has become )?(?:swollen|swelling)|swelling (?:spreading )?(?:to |in |near |around |under |of )(?:my |the |both )?(?:eyes?|neck|throat|eyelids?))\b/g,
    /(?:眼周|眼睛|眼眶|眼皮|眼部|脖子|颈部|面颈部|咽喉|喉咙)(?:都|也|开始|周围|有|明显)?(?:肿胀|肿了|发肿|红肿|肿)|(?:迅速|快速|飞快)(?:地)?(?:肿胀|肿大|肿起来)|肿胀(?:迅速|快速|扩散|蔓延)|肿到(?:眼|脖|颈)/g,
  ],
  trauma: [
    /\b(?:jaw fracture|fractured jaw|broken jaw|broke (?:my |his |her )?jaw|(?:major|severe|serious) (?:facial|face|jaw) (?:injury|trauma)|knocked unconscious|lost consciousness)\b/g,
    /(?:颌骨骨折|下巴骨折|严重(?:的)?(?:面部|脸部|颌部|颌面部)(?:外伤|损伤|受伤)|意识丧失|失去意识|昏迷)/g,
  ],
};

const otherPhrases = {
  fever: [
    /\b(?:fever(?:ish)?|high temperature|facial swelling|swollen (?:face|cheek)|(?:face|cheek) (?:is |has |feels )?(?:swollen|swelling)|swelling (?:of|in|on) (?:the |my )?(?:face|cheek))\b/g,
    /发热|发烧|高烧|面部肿胀|脸(?:颊|部)?(?:发|有点|很)?肿|半边脸都肿/g,
  ],
  severe: [
    /\b(?:severe|unbearable|excruciating|intense)\b|\b(?:can't|cannot|cant|unable to) sleep\b|\b(?:keeps? me awake|wakes? me up)\b/g,
    /剧痛|疼痛剧烈|[疼痛](?:得|的)?(?:剧烈|厉害|受不了|要命|醒|难忍)|无法入睡|睡不着|难以入睡/g,
  ],
  injury: [
    /\b(?:knocked[- ]out (?:my |a |an |his |her |one |adult )*(?:tooth|teeth)|(?:tooth|teeth) (?:was |got |were )?knocked out|(?:dental|tooth) (?:trauma|injury)|avulsed tooth)\b/g,
    /牙外伤|牙齿外伤|牙齿脱落|牙(?:齿)?(?:被|让)?(?:磕|撞|摔|打)掉/g,
  ],
  unprovoked: [/\b(?:spontaneous bleeding|bleed(?:s|ing)? (?:spontaneously|without (?:a trigger|brushing|a reason)))\b|自发(?:性)?出血|无故(?:出|流)血/g],
  spontaneous: [/\b(?:spontaneous (?:tooth )?pain|throb(?:s|bing)? (?:without|on its own))\b|自发(?:性)?(?:跳痛|疼痛|痛|疼)|无刺激(?:也|时也)?(?:跳痛|疼痛)/g],
  lingers: [/\b(?:lingering (?:tooth )?pain|pain (?:that )?lingers|(?:over|more than) (?:30|thirty) seconds)\b|(?:超过|长于)\s*(?:30|三十)\s*秒|刺激(?:停止|消失)后仍(?:疼|痛)/g],
  child: [/\b(?:child|children|kid|toddler|baby teeth|baby tooth|primary tooth|milk tooth)\b|儿童|乳牙|小朋友|小孩|孩子/g],
  wisdom: [/\b(?:wisdom (?:tooth|teeth)|impacted tooth|extraction|tooth (?:removed|pulled)|jaw)\b|智齿|阻生齿|拔牙|颌骨/g],
  patch: [/\b(?:ulcer|mouth sore|white patch|red patch|canker sore)\b|口腔溃疡|口内溃疡|嘴里(?:的)?溃疡|白斑|红斑/g],
  implant: [/\bimplants?\b|种植牙|种植体|牙种植/g],
  cold: [/\b(?:cold|hot) (?:pain|sensitivity)\b|冷热痛|遇[冷热][疼痛]/g],
  gums: [/\b(?:bleeding gums?|gums? (?:are )?bleed(?:s|ing)?|loose tooth|gum recession|receding gums|periodontal|gum disease|gingivitis)\b|牙龈(?:出血|流血|萎缩|红肿)|牙齿松动|牙周|刷牙(?:时)?(?:出血|流血)/g],
  replacement: [/\b(?:dentures?|crowns?|bridge|missing (?:tooth|teeth))\b|义齿|假牙|牙冠|牙桥|缺牙/g],
  braces: [/\b(?:braces|aligners?|crooked|bite problem|crowding|orthodontics?)\b|正畸|牙套|隐形矫治|牙齿不齐|牙列拥挤|矫正牙齿/g],
  single: [/\b(?:tooth ?ache[s]?|(?:tooth|teeth|molar) (?:hurts?|aches?|pain|throbs?)|cavit(?:y|ies)|broken tooth|root canal|tooth sensitivity)\b|牙(?:齿)?(?:很|有点|一直|特别|好)?(?:痛|疼|自发跳痛)|龋齿|蛀牙|根管|牙折/g],
  checkup: [/\bcheck[- ]?up\b|常规检查/g],
};

// Restrict negative scope to a directly preceding denial or a short coordinated
// list. "Cannot swallow" and "bleeding will not stop" are positive reports.
const denied = /(?:\b(?:no longer|no|never had|never|without|denies|deny|neither|nor|not having|not experiencing|not|(?:don't|do not|didn't|did not|doesn't|does not|never) (?:have|experience|feel)|haven't had)(?: any| a| signs of| any signs of)? |(?:没有|没|并无|无|否认|也无|不再有|未出现|未见|不存在|未发生|不是)(?:明显的?|任何|出现|过|了|感到|觉得)?\s*)$/;
const listPrefix = /(?:\b(?:no|without|denies|deny|neither) (?:fever|swelling|facial swelling|severe pain|trouble (?:breathing|swallowing)) (?:or|and|nor) |(?:没有|无|否认)(?:发热|发烧|脸肿|剧痛|呼吸(?:困难)?|吞咽(?:困难)?)(?:或|和|以及|及))$/;
const uncertain = /\b(?:unsure|uncertain|not sure|don't know|do not know|maybe|might have|possibly|not certain|can't tell|cannot tell|can't rule out|cannot rule out)\b|不确定|不知道|不清楚|说不准|可能有|是不是|好像有|无法确定|不能排除/;
const previous = /\b(?:previously|used to|yesterday|last (?:night|week|month|year)|history of|(?:days?|weeks?|months?|years?) ago)\b|以前|过去|曾经|既往|之前|曾有|昨天|昨晚|上周|去年|前几天/;
const ongoing = /\b(?:still|currently|since|continues?|right now|today|ongoing)\b|仍然|还在|持续至今|一直|现在又|至今|依然/;
const resolved = /^(?:(?:and |it |that |now |is |has |it's |i am |i'm |completely |already )*(?:gone|resolved|cleared|better now|back to normal|no longer (?:present|happening))\b|(?:现在|现已|已经|目前|都|完全|已)*(?:消失了?|恢复正常|好了|缓解了|没有了|没事了))/;

function collectMentions(cues, parts, key, patterns, danger) {
  for (const [i, part] of parts.entries()) {
    for (const pattern of patterns) {
      for (const match of part.matchAll(pattern)) {
        const left = part.slice(0, match.index);
        const right = part.slice(match.index + match[0].length).trim();
        if (danger && (uncertain.test(left) || /^(?:maybe|不确定)/.test(right))) {
          cues.add("unsure");
          continue;
        }
        if (denied.test(left) || listPrefix.test(left)) continue;
        const past = previous.test(part) || (/\b(?:had|was having) $/.test(left) && !/\b(?:have|has|i've) had $/.test(left));
        if (past && !ongoing.test(part)) {
          if (resolved.test(right) || resolved.test(parts[i+1] ?? "")) continue;
          if (danger) {
            cues.add("unsure");
            continue;
          }
        }
        cues.add(key);
      }
    }
  }
}

export function assessTriage(profile = {}, answer) {
  const text = String(profile.symptoms ?? "").normalize("NFKC").toLowerCase()
    .replace(/[’‘]/g, "'").replace(/[ \t]+/g, " ").trim();
  if (text.length < 2 || text.length > 800) {
    return { ok: false, field: "symptoms", reason: "Describe the main symptom in 2 to 800 characters." };
  }
  const cues = new Set();
  const parts = text.split(/[.!?;,:。！？；，、\n]+|\b(?:but|however|except|yet)\b|\band (?=(?:i |we |now |my |can['n]|the bleeding))|但是|但|不过(?!(?:来)?气)|可是|然而|(?=现在(?:我)?(?:喘|呼吸|吞|咽|无法))/)
    .map(s => s.trim()).filter(Boolean);
  for (const [key, patterns] of Object.entries(dangerPhrases)) {
    collectMentions(cues, parts, key, patterns, true);
  }
  for (const [key, patterns] of Object.entries(otherPhrases)) {
    collectMentions(cues, parts, key, patterns, false);
  }
  if (/出血|流血|血流|bleed|blood/.test(text)) {
    collectMentions(cues, parts, "bleeding", [
      /(?:止|停)不(?:住|下来|了)|无法止血|不能止血|没法止血|血一直流/g,
      /\bit (?:won't|will not|hasn't|has not|doesn't|does not) stop(?:ped)?\b/g,
    ], true);
    if (/拔牙|extraction|tooth (?:removed|pulled)|tooth was removed/.test(text)) {
      collectMentions(cues, parts, "postExtractionBleeding", [/出血|流血|\bbleeding\b/g], false);
    }
  }
  if (profile.ageGroup === "child") cues.add("child");
  if (Number(profile.temperatureC) >= 38) cues.add("fever");
  if (["weeks", "months"].includes(profile.duration) ||
      /\b(?:weeks|months)\b|(?:几|数|[两二三四五六七八九]|[2-9])\s*(?:个)?(?:星期|周|月)/.test(text)) cues.add("weeks");
  return assessSignals(cues, answer);
}
