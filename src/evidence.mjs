import {teamKey} from './multi-league.mjs';
export function headToHead(rows,home,away,cutoff){
 const h=teamKey(home),a=teamKey(away),seen=new Set();
 if(h===a)return [];
 return rows.filter(r=>Number.isInteger(r.homeGoals)&&Number.isInteger(r.awayGoals)&&r.homeGoals>=0&&r.awayGoals>=0&&Date.parse(r.date)<cutoff&&r.date<new Date(cutoff).toISOString().slice(0,10)&&((teamKey(r.home)===h&&teamKey(r.away)===a)||(teamKey(r.home)===a&&teamKey(r.away)===h))).sort((x,y)=>y.date.localeCompare(x.date)).filter(r=>{const k=JSON.stringify([r.league,r.date,r.home,r.away]);if(seen.has(k))return false;seen.add(k);return true}).slice(0,10).map(r=>({date:r.date,home:r.home,away:r.away,score:[r.homeGoals,r.awayGoals]}));
}
export const validatedForecastModels=Object.freeze(['venue-poisson-v1','ensemble-v2']);
// Maximum age at which cached historical results are still accepted for a
// VERIFIED forecast. Aligned with the history KV expirationTtl (7 days) and
// football-data.co.uk's weekly update cadence: the 6-hourly sync agent keeps
// history fresh in steady state, but a sync outage (rate-limit backoff, deploy
// gap) of up to a week must not silently demote every verified prediction to
// "analysis pending". Stale-but-present evidence is still used and the
// recommendation layer (recommendPick) keeps its own 24h downgrade so such
// forecasts are ranked but never flagged as recommended picks.
export const HISTORY_FRESHNESS_MS=7*86400000;
export function verifyForecast(m,now=Date.now()){
 const reasons=[];
 if(typeof m.home==='string'&&typeof m.away==='string'&&teamKey(m.home)===teamKey(m.away))reasons.push('Home and away identities collide');
 if(m.status!=='upcoming'||m.stale||!(Date.parse(m.kickoff)>now))reasons.push('Fixture unavailable or expired');
 if(!validatedForecastModels.includes(m.model)||m.predictionReason)reasons.push('Model evidence unavailable');
 if(!Array.isArray(m.probs)||m.probs.length!==3||!m.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)||Math.abs(m.probs.reduce((a,b)=>a+b,0)-1)>1e-6)reasons.push('Invalid probability distribution');
 if(!Array.isArray(m.games)||m.games.length!==2||!m.games.every(n=>Number.isInteger(n)&&n>=4))reasons.push('Insufficient venue samples');
 const age=now-Date.parse(m.historyDate);
 if(!Number.isFinite(age)||age<0||age>HISTORY_FRESHNESS_MS)reasons.push('Historical evidence stale');
 return {passed:reasons.length===0,reasons,checkedAt:new Date(now).toISOString(),scope:'Internal consistency; not independent fixture or probability validation'};
}
