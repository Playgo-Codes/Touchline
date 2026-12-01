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

Domestic historical results and the verified statistical forecast are available for the supported leagues listed in `src/historical.mjs`. One persistent ESPN collector handles Saudi, CAF, international and cup histories. It requests one UTC date per scoreboard URL, batches at most seven dates per backfill, retries only transient failures, rejects potentially truncated responses, deduplicates provider event IDs and checkpoints each successful date window. Its historical horizons are two years for Saudi and European cups, three years for CAF club competitions and five years for AFCON. The history health endpoint reports collected matches, scanned and outstanding dates, last successful processing, next execution, freshness, retry state and failure details.

European cup, FA Cup, CAF and Saudi forecasts remain pending or shadow-only until their competition-specific evidence passes validation. Shadow evaluation is strict prior-date walk-forward: same-day and future results are excluded, forecasts are compared with a frequency baseline, and coverage, Brier score, log loss and calibration are reported. Manual review requires at least 100 evaluated matches, two seasons, 12 teams, 50% coverage, better Brier and log loss than baseline, and calibration error no greater than 10%. Production recommendations remain disabled; promotion additionally requires the separate paired-result and future-holdout gates in `src/model-policy.mjs`.

Team identity matching uses league-scoped provider aliases and verified provider team IDs; ambiguous names are not automatically resolved. No mock matches or fabricated scores are generated. The Tanzania-local monthly performance summary includes future scheduled predictions as pending, while its daily totals include only kickoffs on the current Tanzania-local date.

Health responses distinguish checks from completed processing and report freshness per live provider. A stale or unavailable provider degrades the global watchdog even when another provider has a recent success.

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

`OPENAI_API_KEY` is optional. It is not used by the independent statistical engine.

## Remaining production work

- Add authorized Cloudflare deployment credentials.
- Configure external provider credentials if a paid, documented fallback is later approved.
- Verify historical and live multi-league coverage with real season data.
- Replace the bundled Premier League snapshot with durable provider ingestion when an authorized persistent database is configured.

Do not run `npx wrangler deploy` until deployment has been explicitly approved.
