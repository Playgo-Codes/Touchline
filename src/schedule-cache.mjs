export const scheduleCacheKey='forecast-snapshot-v2'; // Bump when forecast semantics or team identities change.
export const maxForecastAge=20*60000;
export function readSnapshot(snapshot,now=Date.now()){
 const age=now-Date.parse(snapshot?.analysedAt||'');
 if(!Array.isArray(snapshot?.matches)||!Number.isFinite(age)||age<0)return {state:'waiting',matches:[],analysedAt:null};
 const expired=age>maxForecastAge;
 return {state:expired?'stale':'ready',analysedAt:snapshot.analysedAt,matches:snapshot.matches.map(m=>{
 const stale=expired||m.stale||(m.status==='upcoming'&&(Date.parse(m.kickoff)<=now||(m.model&&(!Number.isFinite(Date.parse(m.historyDate))||Date.parse(m.historyDate)>now||now-Date.parse(m.historyDate)>86400000))));
 return stale?{...m,stale:true,analysisPending:true,verification:{passed:false},predictionReason:'Cached forecast expired'}:m;
 })};
}
export async function publishSnapshot(env,matches,now=Date.now()){
 const snapshot={analysedAt:new Date(now).toISOString(),matches};
 await env.LIVE_CACHE.put(scheduleCacheKey,JSON.stringify(snapshot),{expirationTtl:86400});
 return snapshot;
}
