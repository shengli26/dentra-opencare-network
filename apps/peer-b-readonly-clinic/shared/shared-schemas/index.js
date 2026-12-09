export const SCHEMA_VERSION = "0.1.0";

export const triageProfileSchema = {
  $id: "https://dentra.example/schemas/triage-profile.json",
  type: "object",
  additionalProperties: false,
  required: ["symptoms", "duration", "ageGroup"],
  properties: {
    symptoms: { type: "string", minLength: 2, maxLength: 800 },
    duration: {
      type: "string",
      enum: ["hours", "days", "weeks", "months"],
    },
    ageGroup: {
      type: "string",
      enum: ["child", "adult", "older_adult"],
    },
    temperatureC: { type: "number", minimum: 34, maximum: 43 },
  },
};

export const agentCardSchema = {
  $id: "https://dentra.example/schemas/agent-card.json",
  type: "object",
  additionalProperties: false,
  required: [
    "id",
    "name",
    "origin",
    "networkUrl",
    "capabilities",
    "manifestVersion",
    "updatedAt",
  ],
  properties: {
    id: { type: "string", minLength: 2, maxLength: 80 },
    name: { type: "string", minLength: 2, maxLength: 120 },
    origin: { type: "string", format: "uri" },
    networkUrl: { type: "string", format: "uri" },
    capabilities: {
      type: "array",
      minItems: 1,
      items: { type: "string" },
    },
    manifestVersion: { type: "string" },
    updatedAt: { type: "string" },
    writeEnabled: { type: "boolean" },
  },
};

export const trustAssessmentSchema = {
  $id: "https://dentra.example/schemas/trust-assessment.json",
  type: "object",
  additionalProperties: false,
  required: ["peerId", "status", "checks", "observedAt"],
  properties: {
    peerId: { type: "string" },
    status: { type: "string", enum: ["pass", "warn", "fail"] },
    checks: {
      type: "array",
      items: {
        type: "object",
        required: ["name", "passed"],
        properties: {
          name: { type: "string" },
          passed: { type: "boolean" },
          detail: { type: "string" },
        },
      },
    },
    observedAt: { type: "string" },
  },
};

export const permissionGrantSchema = {
  $id: "https://dentra.example/schemas/permission-grant.json",
  type: "object",
  additionalProperties: false,
  required: ["peerId", "scope", "fields", "grantedAt"],
  properties: {
    peerId: { type: "string" },
    scope: { type: "string", enum: ["once", "session", "denied"] },
    fields: {
      type: "array",
      items: {
        type: "string",
        enum: ["department", "urgency", "preferredDate", "language"],
      },
    },
    grantedAt: { type: "string" },
  },
};

export const provenanceRecordSchema = {
  $id: "https://dentra.example/schemas/provenance-record.json",
  type: "object",
  additionalProperties: false,
  required: [
    "requestId",
    "stage",
    "sourceOrigin",
    "tool",
    "manifestVersion",
    "ruleVersion",
    "observedAt",
    "outcome",
  ],
  properties: {
    requestId: { type: "string" },
    stage: { type: "string" },
    sourceOrigin: { type: "string" },
    tool: { type: "string" },
    manifestVersion: { type: "string" },
    ruleVersion: { type: "string" },
    observedAt: { type: "string" },
    outcome: { type: "string" },
  },
};

export const slotSchema = {
  $id: "https://dentra.example/schemas/slot.json",
  type: "object",
  additionalProperties: false,
  required: ["id", "department", "date", "time", "clinician", "status"],
  properties: {
    id: { type: "string" },
    department: { type: "string" },
    date: { type: "string", format: "date" },
    time: { type: "string" },
    clinician: { type: "string" },
    status: { type: "string", enum: ["available", "held", "booked"] },
  },
};
