export const CLINICAL_RULE_VERSION = "2026-12-08.1";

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

const RED_FLAGS = [
  {
    code: "airway_or_swallowing",
    pattern: /(difficulty breathing|cannot breathe|trouble swallowing|cannot swallow|呼吸困难|吞咽困难|无法吞咽)/i,
    advice: "Seek emergency medical care now because breathing or swallowing may be affected.",
  },
  {
    code: "spreading_swelling",
    pattern: /(rapid swelling|spreading swelling|eye swelling|neck swelling|肿胀迅速|面颈部肿胀|眼周肿胀)/i,
    advice: "Seek urgent emergency assessment for rapidly spreading facial, eye or neck swelling.",
  },
  {
    code: "uncontrolled_bleeding",
    pattern: /(uncontrolled bleeding|won't stop bleeding|止血不住|出血不止)/i,
    advice: "Apply firm pressure and seek emergency care for uncontrolled bleeding.",
  },
  {
    code: "major_trauma",
    pattern: /(jaw fracture|major facial trauma|knocked unconscious|颌骨骨折|严重面部外伤|意识丧失)/i,
    advice: "Seek emergency assessment for major facial trauma or possible jaw fracture.",
  },
];

const ROUTES = [
  {
    department: "pediatric",
    pattern: /(child|baby tooth|primary tooth|儿童|乳牙|小朋友)/i,
    reason: "The request concerns a child or a primary tooth.",
  },
  {
    department: "orthodontics",
    pattern: /(braces|aligner|crooked|bite problem|正畸|牙套|隐形矫治|牙齿不齐)/i,
    reason: "The main need is tooth alignment or bite correction.",
  },
  {
    department: "periodontics",
    pattern: /(bleeding gums|loose tooth|gum recession|periodontal|牙龈出血|牙齿松动|牙龈萎缩|牙周)/i,
    reason: "The symptoms mainly involve the gums or tooth-supporting tissues.",
  },
  {
    department: "oral_surgery",
    pattern: /(wisdom tooth|impacted tooth|extraction|jaw|智齿|阻生齿|拔牙|颌骨)/i,
    reason: "The request may need an extraction or oral-surgery assessment.",
  },
  {
    department: "endodontics",
    pattern: /(toothache|cold pain|hot pain|cavity|broken tooth|root canal|牙痛|冷热痛|龋齿|蛀牙|根管|牙折)/i,
    reason: "The main problem is tooth pain, decay or possible pulp involvement.",
  },
  {
    department: "prosthodontics",
    pattern: /(denture|crown|bridge|missing tooth|义齿|假牙|牙冠|牙桥|缺牙修复)/i,
    reason: "The request concerns replacement or restoration of missing tooth structure.",
  },
  {
    department: "implant",
    pattern: /(implant|种植牙|种植体)/i,
    reason: "The visitor is asking about dental implant care.",
  },
  {
    department: "oral_medicine",
    pattern: /(ulcer|white patch|red patch|dry mouth|burning mouth|口腔溃疡|白斑|红斑|口干|灼口)/i,
    reason: "The main problem involves oral mucosa or a persistent oral lesion.",
  },
];

function normalizeProfile(profile = {}) {
  return {
    symptoms: String(profile.symptoms || "").trim(),
    duration: String(profile.duration || "days"),
    ageGroup: String(profile.ageGroup || "adult"),
    temperatureC: Number.isFinite(Number(profile.temperatureC))
      ? Number(profile.temperatureC)
      : null,
  };
}

export function assessTriage(profile) {
  const input = normalizeProfile(profile);
  if (input.symptoms.length < 2) {
    return {
      ok: false,
      reason: "Describe the main symptom in at least two characters.",
      field: "symptoms",
    };
  }

  const redFlags = RED_FLAGS.filter((flag) => flag.pattern.test(input.symptoms));
  if (redFlags.length) {
    return {
      ok: true,
      urgency: "emergency",
      department: "emergency",
      departmentLabel: DEPARTMENTS.emergency,
      reason: redFlags[0].advice,
      redFlags: redFlags.map((flag) => flag.code),
      ruleVersion: CLINICAL_RULE_VERSION,
      disclaimer: "This is safety routing, not a diagnosis.",
    };
  }

  const route = ROUTES.find((candidate) => candidate.pattern.test(input.symptoms)) || {
    department: "oral_medicine",
    reason: "The description is nonspecific, so a broad oral assessment is the safest starting point.",
  };
  const fever = input.temperatureC !== null && input.temperatureC >= 38;
  const severePain = /(severe|unbearable|can't sleep|剧痛|无法入睡)/i.test(input.symptoms);
  const facialSwelling = /(facial swelling|swollen face|面部肿胀|脸肿)/i.test(input.symptoms);
  const urgency = fever || severePain || facialSwelling ? "urgent" : "routine";

  return {
    ok: true,
    urgency,
    department: route.department,
    departmentLabel: DEPARTMENTS[route.department],
    reason: urgency === "urgent"
      ? `${route.reason} Fever, severe pain or facial swelling supports assessment within 24 hours.`
      : route.reason,
    redFlags: [],
    ruleVersion: CLINICAL_RULE_VERSION,
    disclaimer: "This is safety routing, not a diagnosis or treatment recommendation.",
  };
}
