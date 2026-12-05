# Learning release runbook

Last known successful deployment: main e25ec78c1a2f0700ea890f46057e303dca6fa251, GitHub Actions run 47279103575, Cloudflare version b99e8aed-cdca-4fcf-8d99-0e19527fc182 (2026-12-04 06:09 UTC). Confirm active deployment and rollback availability immediately before release; this is a historical reference, not a live Cloudflare check.

## Before merge
- Require exact-head standard CI and ensemble comparison success; review champion equivalence and PR checks.
- Verify forecast-generation provenance, not merely recording-time fingerprints; reject unknown cached provenance for learning.
- Verify actual Durable Object runtime and scheduler in isolated staging; no production bindings in staging.
- Capture authenticated production coverage, performance, scheduler and ledger health; record active Worker version and storage compatibility.
- Keep automatic model promotion disabled. Research-only deployment is not evidence of improved accuracy.

## Rollback
If health, synchronization, ledger integrity or prediction availability regress, stop release and use the confirmed previous version. Historical reference command: `npx wrangler rollback b99e8aed-cdca-4fcf-8d99-0e19527fc182`. Rollback requires authorized Cloudflare access. Worker rollback does not restore KV or Durable Object data; inspect compatibility and never delete prediction records. Verify health and coverage after rollback. No rollback rehearsal has yet been performed.
