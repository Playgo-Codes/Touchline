// E-FOOTBALL (eFootball esports) provider adapter.
//
// IMPORTANT: E-FOOTBALL is NOT registered in src/live.mjs `feedLeagues` because no
// verified, provider-confirmed scoreboard was confirmed at audit time (ESPN's public
// soccer scoreboard does not cover eFootball). This module is a scaffold so the league
// can be wired in LATER without fabricating data, once a verified source is configured.
//
// Contract: this adapter NEVER invents scores, statuses, minutes or teams. It only
// returns events a real provider confirmed, in the ESPN event shape parseLive() already
// consumes (events[].competitions[0].competitors[home/away], status.type, date). On any
// error, missing config or empty payload it returns [] (no matches), which the UI then
// surfaces as "No verified data for E-FOOTBALL yet."
//
// To activate (after a provider is verified and scope is confirmed):
//   1. Confirm the official league name + slug with the owner.
//   2. Set EFOOTBALL_PROVIDER ('json' fetches EFOOTBALL_FIXTURES_URL; 'kv' reads
//      LIVE_CACHE key 'efootball:fixtures') and the URL/credentials.
//   3. Register ['E-FOOTBALL', EFOOTBALL_SENTINEL_ID] in feedLeagues and route that
//      sentinel id to fetchEFootballEvents() inside liveFeed() instead of hitting ESPN.

export const EFOOTBALL_LEAGUE_NAME = 'E-FOOTBALL';
/** Namespaced id that cannot collide with real ESPN soccer slugs. */
export const EFOOTBALL_SENTINEL_ID = 'efootball.live';

/**
 * Fetch E-FOOTBALL events from the configured provider.
 * @param {object} env - Worker env (EFOOTBALL_PROVIDER, EFOOTBALL_FIXTURES_URL, LIVE_CACHE)
 * @param {{dates?: string}} [_dateRange] - reserved for date-window selection
 * @returns {Promise<object[]>} ESPN-shape events; [] when unset/empty/invalid
 */
export async function fetchEFootballEvents(env, _dateRange) {
  const provider = env?.EFOOTBALL_PROVIDER;
  try {
    if (provider === 'json') {
      const url = env?.EFOOTBALL_FIXTURES_URL;
      if (!url) return [];
      const r = await fetch(url, {
        signal: AbortSignal.timeout(6500),
        headers: { Accept: 'application/json', 'User-Agent': 'Touchline/1.0' },
      });
      if (!r.ok) return [];
      const json = await r.json();
      return Array.isArray(json?.events) ? json.events : [];
    }
    if (provider === 'kv') {
      const cached = await env?.LIVE_CACHE?.get('efootball:fixtures', 'json');
      return Array.isArray(cached?.events) ? cached.events : [];
    }
  } catch {
    // Never throw for a provider failure; return no events (no fabrication).
  }
  return [];
}
