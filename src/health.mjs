export function healthSummary(feed, now = Date.now()) {
 const checkedAt = feed?.checkedAt || null;
 const lastSuccess = feed?.lastSuccess || null;
 const lastSuccessAge = lastSuccess ? now - Date.parse(lastSuccess) : Infinity;
 // Feed heartbeat: tolerate up to 6 minutes (was 3) so multi-league sync cycles do not false-positive.
 const recentlySuccessful = Boolean(feed?.online) && Number.isFinite(lastSuccessAge) && lastSuccessAge >= 0 && lastSuccessAge < 360000;
 const providers=(feed?.providers||[]).map(provider=>{
  const providerLastSuccess=provider?.lastSuccess||null,age=providerLastSuccess?now-Date.parse(providerLastSuccess):Infinity;
  // Per-provider healthy window extended to 10 minutes (was 150s) — sequential league fetches cannot all stay under 2.5m.
  const state=provider?.online===true&&Number.isFinite(age)&&age>=0&&age<600000?'healthy':providerLastSuccess&&Number.isFinite(age)&&age>=0?'stale':'unavailable';
  return {league:provider?.league||'unknown',state,lastSuccess:providerLastSuccess,ageSeconds:Number.isFinite(age)&&age>=0?Math.floor(age/1000):null,consecutiveFailures:provider?.consecutiveFailures||0,matchCount:provider?.matchCount||0};
 });
 const healthyCount=providers.filter(p=>p.state==='healthy').length;
 const staleCount=providers.filter(p=>p.state==='stale').length;
 // Overall healthy when a clear majority of providers are healthy (not requiring every one of 58).
 const providersHealthy=providers.length>0&&healthyCount>=Math.max(1,Math.ceil(providers.length*0.6));
 const providersDegraded=providers.length>0&&(healthyCount+staleCount)>=Math.ceil(providers.length*0.5);
 return {
  worker: 'Touchline live-score worker',
  heartbeat: checkedAt,
  watchdog: !recentlySuccessful?'missed':providersHealthy?'healthy':providersDegraded?'degraded':'missed',
  feedState: feed?.state || 'waiting',
  feedOnline: Boolean(feed?.online),
  checkedAt,
  lastSuccess,
  providerCount: providers.length,
  providersHealthy: healthyCount,
  providersStale: staleCount,
  providerHealth:providers
 };
}
