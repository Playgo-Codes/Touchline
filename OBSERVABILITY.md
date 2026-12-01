# Observability

Quick reference for operating Touchline after the production audit.

## Endpoints

- `GET /health` — worker + feed health. Returns:
  - `feedState` (`online` | `degraded` | `offline`), `feedOnline`, `stale`, `staleReason`
  - `checkedAt`, `lastSuccess`, `heartbeat`, `watchdog` (`healthy` if heartbeat < 180s old, else `missed`)
  - `kvBinding`, `coordinatorBinding` (whether the KV and SyncCoordinator bindings are present)
  - `providers[]` — per-league `{league, online, matchCount, lastSuccess, lastError}`
  - HTTP **200** when online or degraded (serving stale), **503** only when fully down (`offline` with no `lastSuccess`).
  - `Cache-Control: no-store`.
- `GET /schedule` — public schedule + prediction payload. `Cache-Control: public, max-age=55, stale-while-revalidate=600`.
  - `feed.stale` and `feed.staleReason` are present on the `feed` object.
- `POST /sync` — authenticated forced refresh. Requires `Authorization: Bearer <WORKER_SYNC_SECRET>`. Idempotent single-flight via the `SyncCoordinator` Durable Object.

## What `stale` means

`feed.stale === true` means at least one provider failed on the last cycle and the
Worker is serving the last good KV-cached value (≤ 24h old) for that league. The data
is real (provider-confirmed), just not fresh. The UI shows "Showing cached data".
This is **not** an error: the response is HTTP 200. A `staleReason` of
`all-providers-failed` means every league failed; `partial-provider-failure` means some.

## Logs

The Worker logs JSON-ish lines via `console.error`/`console.log` with a message
string. Key log sources:
- `Live feed KV read failed` / `Live feed KV write failed` — KV binding issues.
- `Touchline request failed` — top-level handler exception (returns 500 `{error,code,requestId}`).
- `Agent cycle failed` — the per-minute cron cycle threw.

Non-2xx responses include a `requestId` (`crypto.randomUUID()`) in the JSON body
(`{error, code, requestId}`) to correlate with logs.

## Debugging a missing league

1. `GET /health` and check `providers[]` for the league: is `online` false? `lastError` tells you why.
2. If `online` is true but `matchCount` is 0, the provider returned no events for the current window — this is expected for off-season competitions; the UI shows "No verified data for <league> yet."
3. If the league is not in `providers[]` at all, it is not registered in `src/live.mjs` `feedLeagues`.
4. `parseLive` drops events that lack a home/away team, a status type, or a parseable date — check the provider payload shape.

## Build-time safety

`node src/build.mjs` refuses to emit `dist/server/index.js` if it contains secret-shaped
strings (GitHub PAT, OpenAI-style key, AWS access key id, private key block, bearer token
literal). Secrets must only be read from `env` at runtime.

## What still needs credentials/decisions

- Cloudflare deploy token + account id (for `wrangler deploy`).
- Confirm the committed KV namespace id belongs to the intended Cloudflare account.
- E-FOOTBALL: scope confirmation + a verified provider URL (see README).
