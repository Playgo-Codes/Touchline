export function healthSummary(feed, now = Date.now()) {
 const checkedAt = feed?.checkedAt || null;
 const lastSuccess = feed?.lastSuccess || null;
 const lastSuccessAge = lastSuccess ? now - Date.parse(lastSuccess) : Infinity;
 const recentlySuccessful = Boolean(feed?.online) && Number.isFinite(lastSuccessAge) && lastSuccessAge >= 0 && lastSuccessAge < 180000;
 const providers=(feed?.providers||[]).map(provider=>{
  const providerLastSuccess=provider?.lastSuccess||null,age=providerLastSuccess?now-Date.parse(providerLastSuccess):Infinity;
  const state=provider?.online===true&&Number.isFinite(age)&&age>=0&&age<150000?'healthy':providerLastSuccess&&Number.isFinite(age)&&age>=0?'stale':'unavailable';
  return {league:provider?.league||'unknown',state,lastSuccess:providerLastSuccess,ageSeconds:Number.isFinite(age)&&age>=0?Math.floor(age/1000):null,consecutiveFailures:provider?.consecutiveFailures||0,matchCount:provider?.matchCount||0};
 });
 const providersHealthy=providers.length>0&&providers.every(provider=>provider.state==='healthy');
 return {
  worker: 'Touchline live-score worker',
  heartbeat: checkedAt,
  watchdog: !recentlySuccessful?'missed':providersHealthy?'healthy':'degraded',
  feedState: feed?.state || 'waiting',
  feedOnline: Boolean(feed?.online),
  checkedAt,
  lastSuccess,
  providerCount: providers.length,
  providerHealth:providers
 };
}
