Build: `npm install` then `node src/build.mjs`.

The Worker uses a configured Cloudflare KV binding named `LIVE_CACHE` and a one-minute cron. It polls ESPN public scoreboard endpoints with 6.5-second request timeouts, up to three attempts for retryable failures, exponential backoff and a 55-second successful/cache-check window. Provider data is cached in KV for up to 24 hours, including the last successful response. Supplemental Saudi, CAF and cup history uses bounded windows of one request per UTC date, with response validation, deduplication and controlled retries.

ESPN scoreboards are unofficial public endpoints and may change or block requests; they provide no uptime guarantee. The scheduled Worker continues independently of an open browser. Verified domestic forecasts use supported football-data.co.uk league history. Supplemental cup and CAF/Saudi models stay pending or shadow-only until evidence and competition format meet their validation gates. Do not consider this deployment proven until the configured namespace/account and the live Worker have been verified.

`/sync` and `/schedule?refresh=1` require `Authorization: Bearer <WORKER_SYNC_SECRET>` and return 503 when the secret is not configured. Never put secrets in query strings or frontend code.
