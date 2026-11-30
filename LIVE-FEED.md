Build: `npm install` then `node src/build.mjs`.

The Worker uses a configured Cloudflare KV binding named `LIVE_CACHE` and a one-minute cron. It polls ten ESPN public scoreboard endpoints with 6.5-second request timeouts, up to three attempts, exponential backoff and a 55-second successful/cache-check window. Provider data is cached in KV for up to 24 hours, including the last successful response.

ESPN scoreboards are unofficial public endpoints and may change or block requests; they provide no uptime guarantee. The scheduled Worker continues independently of an open browser. The configured fixture and statistics ingestion/model remain Premier League-specific; the other competitions currently supply live scoreboard data only. Do not consider this deployment proven until the configured namespace/account and the live Worker have been verified.

`/sync` and `/schedule?refresh=1` require `Authorization: Bearer <WORKER_SYNC_SECRET>` and return 503 when the secret is not configured. Never put secrets in query strings or frontend code.
