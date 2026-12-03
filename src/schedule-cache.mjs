export const scheduleCacheKey='forecast-snapshot-v2'; // Bump when forecast semantics or team identities change.
export const maxForecastAge=45*60000; // Allow background refresh lag without blanking the board
export function readSnapshot(snapshot,now=Date.now()){
 const age=now-Date.parse(snapshot?.analysedAt||'');
 if(!Array.isArray(snapshot?.matches)||!Number.isFinite(age)||age<0)return {state:'waiting',matches:[],analysedAt:null};
 const expired=age>maxForecastAge;
 return {state:expired?'stale':'ready',analysedAt:snapshot.analysedAt,matches:snapshot.matches.map(m=>{
 const stale=expired||m.stale||(m.status==='upcoming'&&(Date.parse(m.kickoff)<=now||(m.model&&(!Number.isFinite(Date.parse(m.historyDate))||Date.parse(m.historyDate)>now||now-Date.parse(m.historyDate)>86400000))));
 if(!stale)return m;
 // Stale-while-revalidate: keep last good probabilities so the board is not wiped to analysisPending (no reason).
 const hasProbs=Array.isArray(m.probs)&&m.probs.length===3&&m.probs.every(p=>Number.isFinite(p));
 if(hasProbs)return {...m,stale:true,analysisPending:false,predictionReason:m.predictionReason||'Cached forecast aging — revalidation in progress',verification:m.verification||{passed:false}};
 return {...m,stale:true,analysisPending:true,verification:{passed:false},predictionReason:m.predictionReason||'Cached forecast expired'};
 })};
}
export async function publishSnapshot(env,matches,now=Date.now()){
 const snapshot={analysedAt:new Date(now).toISOString(),matches};
 await env.LIVE_CACHE.put(scheduleCacheKey,JSON.stringify(snapshot),{expirationTtl:86400});
 return snapshot;
}
export async function publicSnapshot(raw,env){
 let snapshot=readSnapshot(raw);
 if(snapshot.state==='waiting'&&env.SYNC_COORDINATOR){
  try{
   const coordinator=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
   const response=await coordinator.fetch('https://internal/published-forecast');
   if(response.ok)snapshot=readSnapshot(await response.json());
  }catch(error){console.warn('Published forecast unavailable',error?.message);}
 }
 return snapshot;
}
