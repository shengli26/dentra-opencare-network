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

1. Open DENTRA and run the deterministic dental safety routing form.
2. Open **Explore public peers** and select **Refresh directory**.
3. Select Aiya, choose **Allow once**, open the clinic, search simulated slots and create a demo appointment.
4. Return to DENTRA, select Harbor and verify that it exposes slot search but no booking action.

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

- Node.js 22 or newer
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
2. DENTRA's deterministic rules return emergency/routine urgency and a department.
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
