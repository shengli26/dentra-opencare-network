# Shared schemas

Canonical data contracts used by all three Agent Sites. `scripts/sync-shared.mjs`
copies this package into each static site before the network build.

The current schemas cover `TriageProfile`, `AgentCard`, `TrustAssessment`,
`PermissionGrant`, `ProvenanceRecord` and `Slot`. They are intentionally data-only and
contain no patient identity fields.
