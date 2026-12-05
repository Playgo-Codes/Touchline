# Touchline
Touchline is a Cloudflare Worker application that preserves the existing Match overview UI and adds server-side live football data.

## Development

```powershell
npm ci
npm test
npm run build
npm run dev
```

The build uses esbuild and Wrangler from the existing package manifest. `src/build.mjs` generates ignored `src/generated.mjs` and bundles `dist/server/index.js`.

## Data providers

The live-score service currently uses ESPN's unofficial public scoreboard endpoints. It verifies providers for:

- Premier League
- La Liga
- Bundesliga
- Serie A
- Ligue 1
- Eredivisie
- Primeira Liga
- UEFA Champions League
- UEFA Europa League
- UEFA Conference League
- EFL Championship
- Scottish Premiership
- Belgian Pro League
- Turkish Super Lig
- FA Cup
- CAF Champions League
- CAF Confederation Cup
- Africa Cup of Nations
- FIFA World Cup
- Saudi Pro League

ESPN availability and terms are not guaranteed. Provider-confirmed statuses are used; kickoff time alone never marks a match live or finished.

Domestic historical results and the verified statistical forecast are available for the supported leagues listed in `src/historical.mjs`. One persistent ESPN collector handles every league in `src/live.mjs`: Saudi, CAF, international, the cups and the domestic leagues. It requests one UTC date per scoreboard URL, batches at most seven dates per backfill, retries only transient failures, rejects potentially truncated responses, deduplicates provider event IDs and checkpoints each successful date window. Its historical horizons are two years for Saudi, the cups and the domestic leagues, three years for CAF club competitions and five years for AFCON. The history health endpoint reports collected matches, scanned and outstanding dates, last successful processing, next execution, freshness, retry state and failure details.

### Touchline Rank history backfill

Touchline Rank, team profiles and competition strength read only records with ESPN provenance from the `expanded-history:<league>` KV keys. The collector fills those keys automatically on its bounded schedule: one league per five-minute slot, newest dates first, one to three ESPN scoreboard requests per visit, capped at 3,000 matches and 10 MB per league. Nothing needs to be run by hand: after a deploy the keys accumulate as the cron works through the rotation. Expect current-season evidence within days and the full two-year window within a few weeks; `/history-health` reports per-league progress and `/rank-health` the per-league monitor state. Football-data.co.uk season CSVs (`history:<league>:<year>`) still feed the domestic forecast models, but they never rank because their provenance is not ESPN. The minimum evidence thresholds (10 matches per team, 20 for cross-league strength) are not relaxed to make pages look full.

European cup, FA Cup, CAF and Saudi forecasts remain pending or shadow-only until their competition-specific evidence passes validation. Shadow evaluation is strict prior-date walk-forward: same-day and future results are excluded, forecasts are compared with a frequency baseline, and coverage, Brier score, log loss and calibration are reported. Manual review requires at least 100 evaluated matches, two seasons, 12 teams, 50% coverage, better Brier and log loss than baseline, and calibration error no greater than 10%. Production recommendations remain disabled; promotion additionally requires the separate paired-result and future-holdout gates in `src/model-policy.mjs`.

Team identity matching uses league-scoped provider aliases and verified provider team IDs; ambiguous names are not automatically resolved. No mock matches or fabricated scores are generated. The Tanzania-local monthly performance summary includes future scheduled predictions as pending, while its daily totals include only kickoffs on the current Tanzania-local date.

Health responses distinguish checks from completed processing and report freshness per live provider. A stale or unavailable provider degrades the global watchdog even when another provider has a recent success.

## Global competition discovery

Touchline discovers competitions worldwide without source-code changes:

1. The Discovery Agent enumerates the provider's own league catalogue (ESPN core API, 300 soccer leagues listed) and merges a curated candidate list covering all six confederations - including priority African candidates - into a persistent registry (Durable Object storage, sharded, capped at 2 000 competitions).
2. Each candidate is verified against real provider data (league detail plus a scoreboard probe) before anything else happens. Competitions the provider does not carry stay in the registry as `insufficient evidence` or `provider unavailable` - visible, never silently dropped.
3. Verified competitions join the bounded history collector rotation automatically (capped at 40 registry leagues beyond the curated base, at most three provider requests per visit, one league per five-minute slot).
4. Evidence counts sync back into the registry every discovery step. Competitions may only advance one lifecycle step at a time: DISCOVERED -> RESEARCHING -> COLLECTING -> VALIDATING -> SHADOW -> VERIFIED -> ACTIVE, with side states for missing evidence, unavailable providers, degradation, suspension and discontinuation. Activation additionally requires a completed statistical validation and an explicit operator promotion flag - discovery alone can never activate predictions.
5. Men's, women's and youth competitions live in separate registry populations and are never ranked against each other.

Provider research - what each source covers, costs and licensing - is documented in `docs/provider-matrix.md`, including the verified finding that ESPN carries no Tanzanian competition today (the discovery pipeline keeps Tanzania queued for a licensed provider).

Public endpoints:

- `/competitions` - the registry with confederation, country, state, gender, type, search, pagination
- `/discovery-health` - discovery agent receipt (last run, processed count, next run)

The dashboard's Discover page shows the pipeline metrics, coverage by confederation, per-competition lifecycle state and evidence, with filters and lazy pagination.

## Worker endpoints

- `/` — application
- `/schedule` — schedule and prediction payload
- `/health` — worker heartbeat and provider health
- `/sync` — authenticated forced live-feed refresh; send `Authorization: Bearer <WORKER_SYNC_SECRET>`
- `/schedule?refresh=1` — disabled; returns HTTP 409. Forecasts are refreshed in the background.
- `/agent-status` — restricted public agent activity.
- `/agent-health`, `/fixture-health`, `/history-health`, `/caf-model-health`, `/shadow-model-health`, `/analysis-health`, `/forecast-health`, `/admin` and `/prediction-*` — require admin authentication.

The synchronization endpoint fails closed when `WORKER_SYNC_SECRET` is missing. `.dev.vars` may be used for local Wrangler secrets; `.env.example` contains placeholders only. Do not expose provider or AI secrets in frontend code.

## Cloudflare deployment

```powershell
npx wrangler kv namespace create LIVE_CACHE
```

The configured production namespace ID is in `wrangler.toml`. Confirm it belongs to the intended Cloudflare account. Then validate configuration without deploying:

```powershell
npm run deploy:check
```

The Worker cron is configured every minute. Live provider calls use a 55-second KV cache window, request timeouts, three attempts and exponential backoff. KV caches the last successful provider response for 24 hours. A browser is not required.

For Cloudflare secrets:

```powershell
npx wrangler secret put WORKER_SYNC_SECRET
npx wrangler secret put ADMIN_REPORT_SECRET
npx wrangler secret put OPENAI_API_KEY
```

### Licensed news feed (optional)

The News Room publishes verified match reports on its own. To add a wire feed the operator must supply an operator-approved, licensed HTTPS JSON feed and configure:

```
NEWS_FEED_URL  — https URL of the feed (set with wrangler vars or secrets; never commit it)
NEWS_FEED_HOST — the exact hostname of NEWS_FEED_URL, used as a validation guard
NEWS_DISABLED  — optional; set to "true" to stop news collection
```

The feed must return `{"articles":[{title, sourceName, sourceUrl, publishedAt, category}]}` with `category` of `news` or `rumor`. Articles older than 48 hours, non-HTTPS links and oversized responses are rejected. `/news-health` reports `completed` when the feed answers; the News page shows the Published/Retained counts and states the exact reason when no feed is configured or the feed is unavailable. No feed URL is hard-coded and nothing is scraped.

`OPENAI_API_KEY` is optional. It is not used by the independent statistical engine.

## What the empty states mean

- News Room, "No licensed news feed configured" — no `NEWS_FEED_URL`/`NEWS_FEED_HOST` set; match reports still publish automatically when finals are verified.
- News Room, "News feed unavailable" — the configured feed failed its last collection; collection retries every five minutes.
- News Room, "No articles in the last 48 hours" — feed connected, nothing qualified within the retention window.
- Touchline Rank, "No verified ranking evidence yet" — the ESPN history collector has not verified records for that league yet; the panel lists teams with records, the 10-match minimum, verified matches, the 365-day window and the last monitor state.
- Touchline Rank, "Not enough verified matches to rank teams" — records exist but teams are below the 10-match minimum.
- Competitions tab — cross-league strength needs verified membership plus at least 20 matches; the domestic spread needs 10 ranked teams per league.

These states are honest reporting, not errors; thresholds are never relaxed to fill a page.

## Remaining production work

- Add authorized Cloudflare deployment credentials.
- Configure external provider credentials if a paid, documented fallback is later approved.
- Verify historical and live multi-league coverage with real season data.
- Replace the bundled Premier League snapshot with durable provider ingestion when an authorized persistent database is configured.

Do not run `npx wrangler deploy` until deployment has been explicitly approved.
