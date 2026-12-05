# Touchline UI standards

Touchline is a Cloudflare Worker. The dashboard is plain HTML, CSS and JS: `src/page.html`, `src/style.css` and `src/dashboard.js` are concatenated by `src/build.mjs`. There is no React, Tailwind or TypeScript.

## Bundle structure
- Presentation helpers that need unit tests live in `src/dashboard-reasons.mjs` and `src/discovery-views.mjs`. `src/build.mjs` strips their `export` prefixes and inlines them ahead of `src/dashboard.js`, so keep those files free of imports and DOM access; tests import them directly.
- Competition discovery and the registry live in `src/competition-discovery.mjs` and `src/competition-registry.mjs`. New competitions must never be activated automatically: activation requires the full lifecycle plus the `operatorPromotion` flag.

## Verify before pushing
- `npm test` must pass (includes `tests/frontend-structure.test.mjs`).
- `npm run build` and `npm run deploy:check` must succeed.
- A push to `main` deploys production through `.github/workflows/deploy.yml`.

## Invariants the tests enforce
- Keep ids `#matchDetail`, `#settingsDialog`, `#roleCount`. Use `$('#matchDetail')`, never the bare `dialog` selector.
- Kickoff times use `class="kickoff"` and stay bold.
- Interactive controls have `min-height: 44px`.
- Body stays a flex column with `min-height: 100vh`; `main` flexes; footer uses `.site-footer`.

## Visual rules
- Palette: black surfaces, deep blue (`--blue`) for upcoming and links, gold (`--gold`) for primary actions and accents, green (`--green`) for live and wins, red only for losses and relegation.
- Use tokens from the `:root` block in `style.css`. Do not add new hard-coded colours in templates.
- Every score, minute, kick-off time, table cell and rating uses tabular numerals.
- Surfaces use 1px hairline borders and soft depth. Avoid heavy drop shadows.
- Motion is 150–200ms ease-out and disabled under `prefers-reduced-motion`.
- Loading states use `skeleton()` in `dashboard.js`, not "Loading…" text.
- Reserve width and height for crests and media to avoid layout shift.

## Copy
- Concise football microcopy: `FT`, `Kick-off 19:00 EAT`, `Lineups confirmed`. No placeholder or marketing copy, no decorative emoji.
- Never display unverified data as fact. Use "unavailable" or "not recorded" when a provider has no data.
