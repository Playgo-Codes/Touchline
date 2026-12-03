# Touchline consolidated roadmap

## Release A — finish football intelligence first
- Validate existing team, league, standings, player and historical APIs against actual provider payloads; test deep links, missing logos, mobile layouts, retries, and profile navigation.
- Complete sourced club founding dates, honours, competition champions, player career and season statistics, top scorers. Explicit unavailable states; no invented values.
- Add regression tests and verify exact commit CI, deployment and production endpoints before declaring complete.

## Release B — public News Room
- Public navigation News, subnavigation Latest News and Rumors; mobile Threads-style feed, article detail URLs, related matches/clubs/leagues/players, timestamps and source links.
- News & Editorial Agent: permitted RSS/API ingestion, source allowlist, provenance, event deduplication, original concise summaries, source links, corrections and retractions. Never copy full copyrighted articles or bypass access controls.
- Proposed polling: news 5 min, breaking 2 min, rumors 15 min, subject to source limits and budget. Pre-match 24h and 1h, significant verified live events, post-match confirmed results.
- Distinguish confirmed news, attributed reports, unconfirmed rumors, analysis; do not auto-publish unsupported claims. Queue review for sensitive/conflicting stories. Agent health, last run, next run, backlog, errors, publishing counts and kill switch.
- Persistent article and source records, idempotent publishing, separate scheduled workload from score pipeline, bounded concurrency, retries, rate limits, cost cap. No paid provider or AI spend without approval.
- Public read/share; authenticated likes, threaded comments/replies, reposts, bookmarks, follows and reports. Server-side identity, uniqueness, rate limits, moderation, sanitization, abuse reporting and deletion controls. No fake engagement.
- Acceptance: actual sourced article publication, rumor labels, duplicate suppression, corrections, mobile and desktop navigation, authenticated interactions and persistence, regression tests, CI and production verification. No regression to live score or prediction pipeline.

Status: roadmap only. Release A incomplete; Release B not implemented.
