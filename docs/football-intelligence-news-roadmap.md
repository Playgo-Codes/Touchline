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


## Release C — Touchline Rank (after News Room acceptance)
- Public Rank navigation after News, with Teams, Players and Competitions tabs, filters by competition, position, season and time window, pagination, ranking movement and methodology.
- Team Monitoring, Player Monitoring, Competition Monitoring, Ranking and Data Verification agents; server-side scheduled execution, bounded workloads, telemetry, retries and no interference with live scores or news.
- Team metrics: played, wins, draws, losses, win rate W/MP, points efficiency (3W+D)/(3MP), goals for/against, recent form, opponent strength and competition strength. Publish raw metrics separately from versioned composite rank; validate minimum sample and comparable time windows; no invented scores.
- Player metrics by position: forwards goals/assists/conversion, wingers creation/dribbles, midfield passing/creation/defensive actions, defenders tackles/interceptions/blocks/aerial duels, keepers saves/save rate/clean sheets/goals prevented when sourced. Normalize per 90 where appropriate; minimum minutes, role-specific weights and coverage gates; do not compare raw goals with goalkeeper saves. Global player ranking only after cross-position calibration.
- Competition ranking: strength and competitiveness reported separately; cross-competition strength requires defensible cross-league evidence, not reputation or raw win rate.
- Every eligible team and player profile displays rank, scope, movement, score, last update and link to leaderboard; insufficient evidence shows Not ranked. Persist versioned snapshots, stable provider IDs, source provenance, deduplication and corrections. Historical rank movement compares like-for-like snapshots.
- Acceptance: real provider payload verification, deterministic rankings, tie policy, missing/conflicting data tests, sample-size tests, mobile and desktop navigation, profile badges consistent with leaderboard, agent health, exact SHA CI and deployment, production smoke tests. No paid services without approval. Ranking formula weights and cadence to be validated before production, not fabricated.
