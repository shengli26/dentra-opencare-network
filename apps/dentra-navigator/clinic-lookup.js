// A small, reusable Open Agentic Web client for public clinic availability.
// Example: after explicit consent, call publicSlots(trustedPeer, signal).
// Filter the returned slots locally. Never put a patient profile into the read.
// Keep this transport instance separate from the assistant's own popup prompts.
import { ActionBridgeClient, setActionWindowPrompt } from "./runtime/action-transport.js?direct";

const clinics = new Map([
  ["aiya-dental-clinic", ["dentra-aiya-clinic", "aiya_dental_clinic", true]],
  ["peer-b-readonly-clinic", ["dentra-harbor-smile", "peer_b_readonly_clinic", false]],
]);

export function knownClinic(peer) {
  const entry = clinics.get(peer?.id);
  if (!entry) return false;
  const [worker, network, booking] = entry;
  const origin = "https://" + worker + ".xsde2023.workers.dev";
  return peer.origin === origin && peer.networkName === network &&
    peer.networkUrl === origin + "/" + network && peer.writeEnabled === booking;
}

setActionWindowPrompt(({ url }) => {
  const popup = window.open(url, "_blank", "popup,width=720,height=760");
  if (!popup) throw Error("Popup blocked");
  return popup;
});

async function withClinic(peer, signal, popup, run) {
  if (!knownClinic(peer) || (popup && !peer.writeEnabled)) throw Error("Unapproved clinic or action");
  signal.throwIfAborted();
  const client = new ActionBridgeClient(peer.origin + "/bridge/action-bridge.html", peer.name);
  const close = () => client.dispose();
  signal.addEventListener("abort", close, { once: true });
  try {
    await client.connect(popup, signal);
    signal.throwIfAborted();
    return await run(client);
  } finally {
    signal.removeEventListener("abort", close);
    close();
  }
}

export function cleanSlots(reply, peer) {
  if (!reply?.ok || reply.clinic?.id !== peer.id || !Array.isArray(reply.slots) ||
      reply.slots.length > 100) throw Error("Unexpected clinic reply");
  return reply.slots.map(({ id, date, time, department, status }) => {
    if (![id, date, time, department].every(v => typeof v === "string") ||
        !/^[A-Z0-9-]{1,64}$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || !/^[a-z_]{1,48}$/.test(department) ||
        status !== "available") throw Error("Invalid slot");
    return { id, date, time, department };
  }).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

export async function publicSlots(peer, signal) {
  return withClinic(peer, signal, false, async client => {
    const catalog = await client.request("catalog");
    if (!catalog.some(a => a.name === "search_slots" && a.effect === "read")) throw Error("Read unavailable");
    signal.throwIfAborted();
    const reply = await client.request("execute", {
      name: "search_slots", args: {}, requestId: crypto.randomUUID(),
    });
    return cleanSlots(reply, peer);
  });
}

// Invoke from the user's click. Confirmation and demo identity stay in the clinic's popup.
export async function requestBooking(peer, slot, signal) {
  return withClinic(peer, signal, true, async client => {
    const reply = await client.request("execute", {
      name: "book_demo_appointment", args: { slotId: slot.id }, requestId: crypto.randomUUID(),
    });
    if (reply?.ok === false) return null;
    if (reply?.ok !== true || reply.status !== "confirmed" || reply.slot?.id !== slot.id ||
        typeof reply.appointmentId !== "string" || !/^AIYA-DEMO-\d{3,8}$/.test(reply.appointmentId)) {
      throw Error("Unknown booking outcome");
    }
    return reply.appointmentId;
  });
}
