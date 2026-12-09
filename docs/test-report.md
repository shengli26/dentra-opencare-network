# DENTRA OpenCare Network verification report

Date: 2026-12-09

## Automated acceptance

- Official network builder completed for DENTRA, Aiya and Peer B.
- Official `--check` validation completed for all three generated networks.
- The deterministic safety router passed the 28-scenario PRD acceptance matrix.
- Permission selection, minimal fields, revocation and provenance state passed.
- Aiya slot search stayed read-only; its returned booking receipt contained no name or phone.
- Peer B matched the shared read shape and exposed no write method.
- Official Runtime copies matched the canonical Runtime hash.
- Deployment header policies included public CORS and sandbox-worker CSP without blocking the action bridge frame.
- Repeating an unchanged permission decision no longer changes state or adds duplicate provenance records.

## Manual usability findings incorporated in v0.1.1

- Directory refresh now reports progress, peer count and refresh time.
- Permission choices now retain a visible selected state and show a clear saved message.
- Provenance explicitly states that the newest activity is first and includes local times.
- An allow decision reveals a direct next-step button to open the selected clinic site.

## Live three-origin integration

The live integration runner started these independent browser origins in one process:

- `http://127.0.0.1:8080` — DENTRA Navigator
- `http://localhost:8081` — Aiya Dental Clinic
- `http://localhost:8083` — Harbor Smile Dental / Peer B

It verified HTTP availability, public protocol files, CORS, the action bridge, the sandbox-worker policy and the official partner checker. Aiya exposed slot search and demo booking to the exact DENTRA origin. Peer B exposed only clinic state and slot search.

## Deliberate MVP limits

- Appointment data is simulated and resets with the page.
- The project performs safety routing, not diagnosis or treatment.
- Free-form agent chat requires the visitor's own supported model key.
- Public HTTPS deployment requires replacing the local network URLs and rebuilding.
- The execution image used for this report did not include a usable Chromium binary, so its optional screenshot step was skipped. HTTP-rendered page content and all JavaScript syntax were still checked.
