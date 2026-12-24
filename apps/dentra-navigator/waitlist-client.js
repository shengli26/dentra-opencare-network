// Local servers and previews keep their own tab-only simulation.
// Never silently replace a failed cloud save with a local record.
export const cloudEnabled = globalThis.location?.origin === "https://dentra-opencare-network.xsde2023.workers.dev";
const endpoint = "https://dentra-waitlist.dentra-opencare.workers.dev/api/demo-waitlist";
const specialties = ["orthodontics", "pediatric", "implant", "prosthodontics"];
const preferences = ["any", "am", "pm"];
const states = ["waiting", "offered", "confirmed", "cancelled"];
const commands = ["join", "read", "release", "confirm", "cancel", "reset"];

// A per-request capability, never passed to the URL, assistant or activity log.
export function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
}

export async function waitlistRequest(token, action, options = {}) {
  if (!/^[0-9a-f]{64}$/.test(token) || !commands.includes(action)) throw Error("Invalid demo command");
  const body = { action };
  if (action === "join") {
    const { preference, department = "orthodontics" } = options;
    if (!preferences.includes(preference) || !specialties.includes(department)) throw Error("Invalid sample");
    Object.assign(body, { preference, department });
  }
  const response = await fetch(endpoint, {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    referrerPolicy: "strict-origin", signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw Error(response.status === 409 ? "State changed" : "Storage unavailable");
  const { entry } = await response.json();
  if (entry === null && (action === "read" || action === "reset")) return null;
  const { reference, department, preference, status, slot, createdAt } = entry ?? {};
  if (!/^WL-[0-9A-F]{8}$/.test(reference) || !specialties.includes(department) ||
      !preferences.includes(preference) || !states.includes(status) || !Number.isSafeInteger(createdAt) ||
      (["offered", "confirmed"].includes(status)
        ? slot !== "2027-01-11 " + (preference === "pm" ? "15:00" : "10:00") : slot !== null) ||
      (action === "join" && (department !== body.department || preference !== body.preference))) {
    throw Error("Unexpected demo response");
  }
  return { reference, department, preference, status, slot, createdAt };
}
