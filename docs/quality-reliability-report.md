# Touchline QA, Reliability, and Production Report

**Review date:** 2026-12-05
**Base:** `main` at `6d1d7d90b3c26a354cd06a0d77035df4a4315915` (includes PR #56)
**Work branch:** `feature/quality-reliability-engineering`

## Defect register

| Priority | Finding | Evidence and reproduction | Resolution |
|---|---|---|---|
| P2 / Medium | `GET /public-health` returned HTTP 500 because the Worker handler accessed `this.agents.storage`, which belongs to the `SyncCoordinator` Durable Object, not the Worker instance. | Reproduced against production twice on 2026-12-05: HTTP 500 in 0.245 seconds; response was `{"error":"Internal server error"}`. | Moved the report construction into `SyncCoordinator.fetch` and made the Worker proxy the request. Added route and coordinator tests. Not deployed. |
| P2 / Medium | Settlement recovery could accept the first of multiple conflicting final results sharing one provider event ID. | Code-path reproduction: provide two final scoreboard events with the same provider ID and teams but different scores. The previous loop settled the first result and ignored the second because the ledger row was already settled. | Recovery now deduplicates identical events and skips conflicting event sets, records the recovery note, and returns a conflict count. Added SQLite-backed integration coverage. |
| P2 / Medium | Pull-request verification omitted dependency audit, browser acceptance, and synthetic performance checks. | The original Verify workflow only ran unit tests, build, and Wrangler dry-run. | Added audit, benchmark, and browser steps to Verify and to the production deploy gate. |
| Blocker | `main` has no configured branch protection / required status checks. | GitHub branch-protection API returned 404 ("Branch not protected"). | Cannot safely change repository-level policy from this branch. Configure required Verify checks before relying on PR checks to block merges. The deploy workflow itself now gates deployment on all its checks. |

## Validation

| Check | Result |
|---|---|
| `npm ci` | Passed; 82 packages audited, 0 vulnerabilities |
| `npm test` | 437 passed, 0 failed, 0 skipped |
| `npm run build` | Passed |
| `npm audit --audit-level=high` | Passed; 0 vulnerabilities |
| `npm run deploy:check` | Passed; 1,389.98 KiB upload, 710.87 KiB gzip |
| Browser acceptance | 9/9 combinations passed: Chromium, Firefox, WebKit at 390 x 844, 768 x 844, and 1280 x 844. Synthetic coverage includes fixture search/status filters, live score and prediction detail, team/player profile routes, settings, agents/news/rank navigation, and the overview performance section. |

Browser checks use synthetic fixtures and mocked API responses. WebKit is browser-engine emulation, not testing on a physical iPhone. The browser suite does not claim exhaustive acceptance of every profile or ranking interaction.

## Synthetic performance benchmark

`tests/performance-bench.mjs` measures the in-process prediction-ranking function on synthetic datasets, with 20 samples per size. It does not issue production requests.

| Synthetic competitions | p50 (ms) | p95 (ms) | p99 (ms) | Error rate | Peak process RSS delta (MiB) |
|---:|---:|---:|---:|---:|---:|
| 100 | 0.891 | 3.503 | 4.101 | 0% | 2.36 |
| 500 | 4.885 | 7.966 | 8.754 | 0% | 2.51 |
| 1,000 | 17.389 | 24.877 | 26.528 | 0% | 4.60 |
| 2,000 | 24.133 | 34.925 | 36.404 | 0% | 9.07 |
| 5,000 | 70.288 | 100.813 | 103.706 | 0% | 19.81 |

RSS is the local Node process peak delta during each measured scenario; it is not Worker memory consumption. Worker CPU time, KV operations, Durable Object workload, provider request volume, API latency percentiles, and production error rates were not available from the read-only endpoints used.

## Production observations

Read-only requests were made to the public Worker on 2026-12-05. No credentials were used or disclosed.

- `/health` returned HTTP 200: watchdog `healthy`, feed `online`, 58 providers, 38 healthy, 6 stale.
- `/schedule` returned HTTP 200: `analysedAt=2026-12-05T09:20:34.781Z`, 475 upcoming fixtures, 475 with three probabilities, 0 marked `analysisPending`.
- `/performance-summary` returned HTTP 200: 250 pending, 0 overdue, 2 excluded, and 0 conflicting in the performance summary. Settlement backlog was 252 total, all awaiting kickoff; 0 awaiting result, overdue, cancelled, rescheduled, postponed, suspended, or unsupported.
- The latest settlement-recovery cycle reported `checked=0`, `settled=0`, `errors=0`, and `checkedAt=2026-12-05T09:35:22.549Z`. This snapshot contained no overdue fixtures to recover; it does not prove a finished-match production settlement.
- `/prediction-history` returned HTTP 401. Pending fixture-level breakdown and confirmed finished-match settlement details therefore could not be independently inspected without authorized credentials. No attempt was made to bypass authentication.
- `/public-health` returned HTTP 500 before this branch's fix. As requested, this branch was not deployed; production remains unchanged.
- `/agent-status` reported 15 tasks: 4 healthy, 2 degraded, and 9 waiting. A waiting state is not evidence that an agent is currently performing work.

Production was not load-tested. No physical mobile device was tested, and provider-failure/timeout scenarios were exercised only with local synthetic responses.

## Security review

The bounded security review reported no vulnerabilities in the reviewed changes. `npm audit --audit-level=high` found zero dependency vulnerabilities. Workflow permissions remain read-only for contents in the Verify workflow; deployment credentials remain scoped to the deployment job.

## Remaining work / blockers

- Deploy neither performed nor requested; the `/public-health` production error remains until a separately authorized deployment.
- Configure branch protection and require the Verify workflow before merging.
- Obtain authorized read access before asserting production fixture-level settlement outcomes or automatic retry effectiveness.
- Consider adding a protected production smoke check after a separately authorized release.
- The browser and synthetic benchmark suites are targeted checks, not exhaustive route coverage, real-network load tests, or measurements of Cloudflare resource consumption.
