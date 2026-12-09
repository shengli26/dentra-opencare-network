# Capability inventory

| Site | Public data | Page state | Operations | Not supported in this build |
| --- | --- | --- | --- | --- |
| DENTRA Navigator | Safety rules, department list, public peer directory | Latest triage, selected peer, session permission, provenance | Assess symptoms, discover peers, choose peer, grant/revoke minimal permission | Diagnosis, prescriptions, payment, identity verification |
| Aiya Dental Clinic | Clinic profile and seeded appointment slots | Holds and demo appointments in the current browser/window | Search slots, review and create a demo appointment | Real clinical care, payment, persistent booking, patient account |
| Peer B | Clinic profile and seeded read-only slots | Search result only | Search slots | Booking or any write |

## Shared reads

- Aiya and Peer B expose only public clinic facts and simulated availability, so their
  bridge reads may be called by the DENTRA origin.
- Aiya exposes one cross-site demo appointment write only to the exact DENTRA origin.
- No partner request includes name, email, phone, booking code or model key.

## Network design

- DENTRA uses one front agent plus a safety-routing specialist because clinical routing
  is a separate deterministic workflow.
- Aiya and Peer B each use one front agent.
- Partner calls use exact local network URLs and the runtime's consent card.
- Public `agent-directory.json` is the discovery demonstration; official partner tools
  remain declared in the DENTRA network, as required by the current MVP runtime.
