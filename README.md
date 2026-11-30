# Touchline

Touchline is a Cloudflare Worker application that preserves the existing Match overview UI and adds server-side live football data.

## Development

```powershell
node src/build.mjs
npx wrangler dev
```

The repository has no Node package manifest and uses standard Node.js plus Cloudflare Workers APIs. Install Wrangler only if needed:

```powershell
npm install --save-dev wrangler
```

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

ESPN availability and terms are not guaranteed. Provider-confirmed statuses are used; kickoff time alone never marks a match live or finished.

The fixture, statistics and prediction data are limited to the existing verified Premier League sources and bundled snapshot. No mock matches or fabricated scores are generated.

## Worker endpoints

- `/` — application
- `/schedule` — schedule and prediction payload
- `/health` — worker heartbeat and provider health
- `/sync?token=...` — authenticated forced live-feed refresh

Set `WORKER_SYNC_SECRET` and call the sync endpoint with the same secret. Do not expose provider or AI secrets in frontend code.

## Cloudflare deployment

```powershell
npx wrangler kv namespace create LIVE_CACHE
```

Add the returned namespace ID to `wrangler.toml`, then deploy:

```powershell
npx wrangler deploy
```

The Worker cron is configured every minute. Live provider calls use a 55-second cache window, retries and exponential backoff. KV caches the last successful provider response for 24 hours. A browser is not required.

For Cloudflare secrets:

```powershell
npx wrangler secret put WORKER_SYNC_SECRET
npx wrangler secret put OPENAI_API_KEY
```

`OPENAI_API_KEY` is optional. It is not used by the independent statistical engine.

## Remaining production work

- Add the real KV namespace ID in `wrangler.toml`.
- Add authorized Cloudflare deployment credentials.
- Configure external provider credentials if a paid, documented fallback is later approved.
- Verify historical and live multi-league coverage with real season data.
- Replace the bundled Premier League snapshot with durable provider ingestion when an authorized persistent database is configured.
