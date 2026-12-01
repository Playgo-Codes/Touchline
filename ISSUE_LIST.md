# Touchline — Issue Scan (Step 0)

Scanned: `src/` (all `.mjs`/`.js`/`.html`/`.css`), `tests/`, `wrangler.toml`, `.env.example`,
`.gitignore`, `LIVE-FEED.md`, `README.md`, `package.json`, `package-lock.json`, `.openai/`,
`training/`. Baseline before changes: `npm ci` + `node src/build.mjs` + `node --test tests/*.test.mjs`
=> **149 tests, 0 failures**.

Legend: CONFIRMED = observed in code. NON-ISSUE = checked and already correct.
FIXABLE = addressed in this branch. EXTERNAL = needs credentials/decision, not code-fixable.

## Config

| # | Issue | Status | file:line | Action |
|---|-------|--------|-----------|--------|
| C1 | Durable Object migration typo `[igrations]` | NON-ISSUE | wrangler.toml:19 | Already `[[migrations]]` + `new_sqlite_classes` — correct |
| C2 | KV namespace id placeholder | NON-ISSUE | wrangler.toml:10 | `baa3ac12...` is a real id; README confirms intentional. Do not touch |
| C3 | `package.json` deps use caret ranges | CONFIRMED FIXABLE | package.json:3-4 | Pin `esbuild`/`wrangler` to exact versions |
| C4 | `.env.example` missing vars read in code | CONFIRMED FIXABLE | .env.example:1-4 | Add `ADMIN_REPORT_SECRET`, `VAPID_*`, `FOOTBALL_DATA_TOKEN`, `EFOOTBALL_*` |
| C5 | cron / KV / DO / secret names match code | NON-ISSUE | wrangler.toml vs service.mjs | `LIVE_CACHE`, `SYNC_COORDINATOR`, `* * * * *` all match |
| C6 | `wrangler deploy --dry-run` parses | NON-ISSUE | — | Verified during build |

## Security

| # | Issue | Status | file:line | Action |
|---|-------|--------|-----------|--------|
| S1 | `/sync` auth via `?token=` query | NON-ISSUE | service.mjs:38 | Already `Authorization: Bearer` header via `authorised()` |
| S2 | Secret compare not constant-time | NON-ISSUE | service.mjs:31-37 | `safeEqual` is fixed-iteration (256) XOR — constant-time |
| S3 | 401 returns plain text, not JSON | CONFIRMED FIXABLE | service.mjs:324,248,257,265 | Return `{error,code}` JSON |
| S4 | Security headers missing | PARTIAL FIXABLE | service.mjs:222-223 | nosniff/DENY/no-referrer/Permissions-Policy present; add CSP |
| S5 | Secrets in frontend bundles | NON-ISSUE (verified) | page.html,style.css,pitch.js,dashboard.js,pwa.mjs | No secrets; build inlines only `page`/`fixtures.json`/`ai-model.json`. Add build-time assert |
| S6 | `.gitignore` missing secret files | NON-ISSUE | .gitignore:1-9 | Already excludes `.env`, `.dev.vars`, `dist/`, `generated.mjs` |
| S7 | `.openai/hosting.json` project id | NON-ISSUE | .openai/hosting.json:2 | `appgprj_…` is a project identifier, not a secret credential |

## Reliability

| # | Issue | Status | file:line | Action |
|---|-------|--------|-----------|--------|
| R1 | Provider retry/backoff not actually run | CONFIRMED FIXABLE | src/live.mjs:36 | `while(attempt<1)` => single attempt; backoff code is dead. README claims 3 attempts + exponential backoff. Fix to 3 attempts |
| R2 | No top-level `stale` flag on feed payload | CONFIRMED FIXABLE | src/live.mjs:76-85 | Has `state` + per-game `stale`; add `stale:boolean` + `staleReason` |
| R3 | Kickoff time marks live/finished | NON-ISSUE | src/live.mjs:17-24,103,75 | `parseLive` status from provider only; `mergeLive:103` only demotes stale upcoming->unknown; `liveFeed:75` retains already-finished games. Invariant holds. Add regression test |
| R4 | Provider parse not wrapped in schema check | PARTIAL FIXABLE | src/live.mjs:11,41 | `parseLive` throws on non-array `events`; `fetchLeague` catches. Add explicit shape validation |
| R5 | Fetch timeouts / UA | NON-ISSUE | src/live.mjs:39, fixtures.mjs:20 | `AbortSignal.timeout(6500)` + UA present on live fetch. Add UA to fixtures fetch |

## Hygiene

| # | Issue | Status | file:line | Action |
|---|-------|--------|-----------|--------|
| H1 | `dist/server` committed to VCS | NON-ISSUE | repo root | Not tracked; `.gitignore` already excludes `dist/` |
| H2 | Mock/fabricated match data | NON-ISSUE (verified) | grep src/ | No mock/fake/sample paths in match-producing code |

## Tests

| # | Issue | Status | file:line | Action |
|---|-------|--------|-----------|--------|
| T1 | Hardcoded league count `=== 20` | CONFIRMED FIXABLE | tests/competition-coverage.test.mjs:2 | Three literals `20`; make dynamic from `feedLeagues.length` |
| T2 | No shared match-shape assertion helper | CONFIRMED FIXABLE | tests/* | Add `assertMatchShape` helper + coverage tests for R2/R3/R4/S1/B4 |

## Frontend

| # | Issue | Status | file:line | Action |
|---|-------|--------|-----------|--------|
| F7 | Hardcoded league list in UI | NON-ISSUE | dashboard.js:98 | Built dynamically from `data.matches` + `data.feed.providers` |
| F1 | No stale banner / no-verified-data empty state | PARTIAL FIXABLE | dashboard.js:83, page.html feed-note | Add stale banner in `#feed-note`; "No verified data" when a league filter yields zero matches |
| F8 | Match overview UI layout | CONSTRAINT | — | Preserve layout; only add states around it |

## E-FOOTBALL (Workstream 9)

| # | Issue | Status | Action |
|---|-------|--------|--------|
| E0 | No verified provider for eFootball esports | EXTERNAL | ESPN does not cover eFootball. No official/Konami public scoreboard found. Scope needs user confirmation. **No live feed added.** Adapter scaffold + env vars added; registration deferred until a provider is verified |

## Needs credentials / decisions (not code-fixable)

- E-FOOTBALL scope confirmation (which competition? official name + slug).
- E-FOOTBALL verified provider URL + credentials (if any).
- Cloudflare deploy token (for `wrangler deploy` — not run here).
- The committed KV namespace id (`baa3ac12...`) should be confirmed to belong to the intended
  Cloudflare account before deploy (README already notes this).
