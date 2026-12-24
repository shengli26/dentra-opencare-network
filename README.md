# DENTRA OpenCare Network

Open Agentic Web implementation of DENTRA: deterministic dental safety routing,
standardized clinic-agent discovery, explicit peer selection and permission, and a
clinic-owned demo appointment flow.

This repository is the v0.1.1 runnable implementation of PRD V1.1. It uses the official
browser Runtime, network builder, partner checker and bridge templates from Cognizant's
`agentic-web` repository. The Runtime copies under each site are unchanged.

Chinese setup and demo instructions: [`docs/QUICKSTART.zh-CN.md`](docs/QUICKSTART.zh-CN.md)

## Live demo

- **DENTRA Navigator:** <https://dentra-opencare-network.xsde2023.workers.dev>
- **Aiya Dental Clinic:** <https://dentra-aiya-clinic.xsde2023.workers.dev>
- **Harbor Smile Dental:** <https://dentra-harbor-smile.xsde2023.workers.dev>

### Judge walkthrough

**[Open the interactive demo](https://dentra-opencare-network.xsde2023.workers.dev/demo)**. Compare two actual rule outputs using fictional reports. Try **Trouble swallowing yesterday** and change the follow-up answer. Select **Braces consultation** and then **Try the waitlist**. Join as the patient, switch to clinic staff to release a matching slot, then switch back to confirm. Reload the tab to check the saved state. This is a public sandbox. Its role switch controls one fictional request and grants no administrative access.

On the [patient site](https://dentra-opencare-network.xsde2023.workers.dev/), try the separate cross-site workflow.

1. Try **3-question check** in English or Chinese. Select **Crowding or braces**, **No pain** and **No bleeding or warning signs**, then **Show route**. The home page also has a **Braces consultation** shortcut.
2. Open **View waitlist & more clinics**. Neither clinic lists orthodontics. Join the demo waitlist, then search nearby sample clinics and extend the search through January 18. Holding a sample slot replaces the waitlist entry.
3. Try **Wisdom tooth pain**. Approve each clinic lookup separately. Aiya can open a demo booking window. Harbor is read-only. Both use fixed January 9–11, 2027 schedules in Wuhan time, replayable on any date.
4. Try **Trouble swallowing**. The demo pauses scheduling and removes previous matches, waitlist entries, holds and grants.

The patient site keeps the waitlist and wider search local by default. On the public site, join the sample waitlist and expand **Optional · Save a demo copy with DENTRA** to see exactly what is stored. Saving requires another click. Refresh the patient page to clear the local view. The page never displays a list of requests. Use fictional cases only. The routing rules have no clinical validation.

### Demo storage and boundaries

The interactive demo has a separate, fixed orthodontics case. **Saved in D1** means the standalone [Worker](worker/waitlist.mjs) has returned the stored state. Switch roles, release an opening, accept it and refresh the same tab to see the confirmation again. **Start a new simulation** retires the previous request. A connection error prompts a recheck before you continue.

On the patient site, copies are available for orthodontics, pediatric dentistry, prosthodontics and implants. Leaving, changing the case or holding a slot requests cancellation. If cancellation cannot sync, the copy expires.

The Worker accepts a fixed set of commands for one synthetic request per random capability. D1 stores the capability digest, random reference, sample specialty, time preference, state, sample slot and timestamp. Entries expire after 30 days. The service accepts no free text, patient names, contact information, model keys or chat history. There is no list endpoint or real appointment. The interactive demo keeps its own capability in session storage to resume on reload. The patient page keeps its separate capability in memory only. Simulated roles grant no clinical permissions.

Local servers and previews run the walkthrough in **This tab** mode. **In memory** means tab storage is unavailable and reloading starts over. `npm run check` tests the production SQL and the state transitions using Node SQLite without remote writes.

The public Navigator calls `dentra-waitlist` at `/api/demo-waitlist`. Deploy `worker/waitlist.mjs` separately with the D1 binding `DB` pointing to `dentra-demo-waitlist`. The Worker checks the Navigator origin and accepts only one request capability per operation. Its scheduled handler removes expired rows in batches. The static sites deploy independently of the Worker.

The deterministic routing, peer directory and clinic pages require no API key. Free-form
agent chat requires a visitor-provided model key, which remains in that browser.

## What runs today

- **DENTRA Navigator** — bilingual dental red-flag and nine-destination routing,
  public `agent-directory.json`, technical trust checks, peer comparison, local
  allow-once/session/deny grants and provenance records.
- **Aiya Dental Clinic** — public clinic facts, simulated slots, a local confirmation
  dialog and a cross-site booking window owned by the Aiya origin. Name and phone stay
  in that window; the calling agent receives only a demo receipt.
- **Harbor Smile Dental (Peer B)** — the same public profile and slot result shapes,
  deliberately read-only, with no booking action.
- **Open Agentic Web files** — HOCON source, generated `.network.json`, manifests,
  `links.json`, `agent-mcp.json`, `.well-known/`, Runtime and action bridges.

Nothing here diagnoses, prescribes, takes payment or contacts a real clinic. All slots
and appointments are simulated.

## Requirements

- Node.js 22.13 or newer
- A modern browser
- An LLM provider key only when testing free-form agent chat. The deterministic UI,
  builds and automated tests need no key.

Use a low-spending-limit key for local testing. Afterward, delete the saved setup in
**AI model settings** and close the tab. Localhost setups are shared across local ports
by the reference Runtime.

## Build and test

From this repository root:

```bash
npm run build
npm run check
npm run check:live
```

`npm run build` copies shared schemas and clinical rules into each static site, then
generates and validates the three published networks. Generated network, discovery and
bridge files must not be edited directly.

`npm run check:live` starts all three origins in one test process, verifies the published
files and CORS headers, and runs the official partner checker. When Chromium is installed,
it also renders three screenshots; otherwise that optional visual step is skipped.

## Run three independent origins

Open three terminals in this repository root:

```bash
npm run serve:dentra
npm run serve:aiya
npm run serve:peer-b
```

Then open:

- DENTRA: <http://127.0.0.1:8080/>
- Aiya: <http://localhost:8081/>
- Peer B: <http://localhost:8083/>

The different host names and ports are intentional. They create three browser origins,
so the consent card, CORS boundary and bridge behavior are real rather than simulated in
one page.

Local network URLs:

- `http://127.0.0.1:8080/dentra_navigator`
- `http://localhost:8081/aiya_dental_clinic`
- `http://localhost:8083/peer_b_readonly_clinic`

## Verify partner exposure

With the Aiya and Peer B servers running:

```bash
node tools/scripts/check_partner.mjs http://localhost:8081/aiya_dental_clinic --origin http://127.0.0.1:8080
node tools/scripts/check_partner.mjs http://localhost:8083/peer_b_readonly_clinic --origin http://127.0.0.1:8080
```

Aiya should expose `search_slots` plus `book_demo_appointment` to DENTRA. Peer B should
expose only `get_clinic_state` and `search_slots`.

## Main flow

1. The visitor describes a concern.
2. DENTRA's deterministic rules return emergency, urgent or routine priority and a department.
3. `agent-directory.json` returns Aiya and Peer B without receiving private data.
4. The visitor selects one peer, then separately chooses allow once, session or deny.
5. The official Runtime presents its cross-origin consent card before fetching a peer.
6. Aiya can return public slots. A booking opens Aiya's own window; identity details
   stay there and only a receipt returns to DENTRA.
7. Peer B returns the same standardized read shape but refuses booking.

## Current protocol compromise

The public directory drives DENTRA's comparison UI, but MVP Profile 0.2/0.3 requires
partner network URLs to be declared in the caller's HOCON. Therefore Aiya and Peer B are
also declared as partner tools. Adding a third peer requires a directory entry and a
network rebuild in this first version; fully dynamic runtime tool injection is not part
of the current reference Runtime.

## Repository map

```text
apps/
  dentra-navigator/
  aiya-dental-clinic/
  peer-b-readonly-clinic/
packages/
  clinical-rules/
  shared-schemas/
scripts/
  sync-shared.mjs
tests/
  core.test.mjs
tools/
  runtime/ scripts/ templates/ references/
docs/
  capability-inventory.md
```

## Public deployment

The three independent origins are deployed with Cloudflare Workers Static Assets:

- DENTRA: <https://dentra-opencare-network.xsde2023.workers.dev>
- Aiya: <https://dentra-aiya-clinic.xsde2023.workers.dev>
- Harbor: <https://dentra-harbor-smile.xsde2023.workers.dev>

Each site publishes its protocol files with CORS through `_headers`. Aiya and Harbor
accept bridge calls only from the declared local development origin and the deployed
DENTRA origin. Pushes to `main` trigger automatic deployment of all three Workers.
