# Live Match Instrument and authorized streaming

## UX
Match details: Instrument, Watch Live (only for eligible broadcasts), Stats, Lineups, Timeline, Predictions. Compact scoreboard, responsive SVG pitch, restrained CSS motion, reduced-motion support. No decorative AI gradients or fake activity.

## Integration
Reuse canonical match IDs and existing live feed agent, Worker cache and provider budgets. Normalize event IDs, revisions, timestamps, team IDs and optional coordinates. Deduplicate and handle VAR corrections, out-of-order events, reconnect and stale snapshots. Render verified coordinates only when supplied; otherwise label event-based illustrative animation. Never synthesize live events. Archive only permitted event data.

## Streaming
Maintain server-side rights registry: match ID, rights holder, evidence URL, permitted playback method, territory, validity window, revocation, source attribution. Fail closed on missing or expired evidence. Free-to-air does not imply internet redistribution rights. Use official embeds or direct authorized HLS; link out where embedding is not permitted. No unauthorized IPTV, proxying, DRM or geographic bypass. Restrict HTTPS origins and CSP, never accept arbitrary user URLs. No recording without explicit rights.

## Dependencies
Inspect existing package manager and lockfile. Prefer native video and lazy-loaded hls.js with bounded retries and cleanup. Official YouTube iframe API when permitted. Add DASH only when required. SVG/CSS rather than a new animation dependency. Test iOS Safari and Android Chrome, desktop, low bandwidth, keyboard and reduced motion.

## Release gates
Feature flag off until verified. Test event deduplication, VAR reversal, stale feed, canonical IDs, rights expiration/revocation, region denial, player teardown, no stream fallback, provider budget and existing prediction regressions. No new prediction model changes. Exact-head CI and reviewed PR required; no deployment before validation.
