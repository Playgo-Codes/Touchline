export function healthSummary(feed, now = Date.now()) {
 const checkedAt = feed?.checkedAt || null;
 const lastSuccess = feed?.lastSuccess || null;
 const lastSuccessAge = lastSuccess ? now - Date.parse(lastSuccess) : Infinity;
 const recentlySuccessful = Boolean(feed?.online) && Number.isFinite(lastSuccessAge) && lastSuccessAge >= 0 && lastSuccessAge < 180000;
 return {
  worker: 'Touchline live-score worker',
  heartbeat: checkedAt,
  watchdog: recentlySuccessful ? 'healthy' : 'missed',
  feedState: feed?.state || 'waiting',
  feedOnline: Boolean(feed?.online),
  checkedAt,
  lastSuccess,
  providerCount: feed?.providers?.length || 0
 };
}
