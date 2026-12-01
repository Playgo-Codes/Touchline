import {parseLive,feedLeagues} from './live.mjs';
export const expandedHistory=Object.freeze(['Saudi Pro League','CAF Champions League','CAF Confederation Cup','Africa Cup of Nations']);
export function historicalScoreboardURL(league,start,end){
 if(!expandedHistory.includes(league))throw Error('Unsupported competition');
 const id=feedLeagues.find(([name])=>name===league)?.[1];
 if(!id||!/^\d{8}$/.test(start)||!/^\d{8}$/.test(end)||start>end)throw Error('Invalid historical window');
 return 'https://site.api.espn.com/apis/site/v2/sports/soccer/'+id+'/scoreboard?dates='+(start===end?start:start+'-'+end)+'&limit=500';
}
export function parseCompetitionHistory(payload,league,now=Date.now()){
 if(!expandedHistory.includes(league))throw Error('Unsupported competition');
 const rows=new Map();
 for(const m of parseLive(payload,league)){
 if(m.status!=='finished'||!m.regulationFinal||!m.providerId||Date.parse(m.kickoff)>=now||!Array.isArray(m.score)||m.score.some(n=>!Number.isInteger(n)||n<0||n>30)||m.home===m.away)continue;
 const row={league,providerId:m.providerId,date:m.kickoff.slice(0,10),home:m.home,away:m.away,homeGoals:m.score[0],awayGoals:m.score[1]};
 if(rows.has(m.providerId)&&JSON.stringify(rows.get(m.providerId))!==JSON.stringify(row))throw Error('Conflicting historical result');
 rows.set(m.providerId,row);
 }
 return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export async function fetchCompetitionHistory(league,start,end,{fetcher=fetch,now=Date.now()}={}){
 const source=historicalScoreboardURL(league,start,end);
 const response=await fetcher(source,{signal:AbortSignal.timeout(6500)});
 if(!response.ok)throw Error('Historical scoreboard HTTP '+response.status);
 const payload=await response.json();
 if(Array.isArray(payload?.events)&&payload.events.length>=500)throw Error('Historical window may be truncated');
 if(!Array.isArray(payload?.events))throw Error('Invalid historical scoreboard payload');
 const matches=parseCompetitionHistory(payload,league,now);
 return {league,source,retrievedAt:new Date(now).toISOString(),matches,state:matches.length?'collected':'empty',modelEnabled:false};
}

const day=86400000;
export async function syncExpandedHistory(env,now=Date.now(),fetcher=fetch){
 const slot=Math.floor(now/60000);if(slot%30!==0)return {state:'waiting'};
 const league=expandedHistory[Math.floor(slot/30)%expandedHistory.length],key='expanded-history:'+league;
 const old=await env.LIVE_CACHE.get(key,'json');
 if(old&&now-Date.parse(old.retrievedAt)<1200000)return {state:'cached'};
 const today=new Date(now).toISOString().slice(0,10);
 const yesterday=new Date(Date.parse(today)-day).toISOString().slice(0,10);
 const recent=old?.latestCollected!==yesterday;
 const next=old?.nextBackfillDate;
 const target=recent?yesterday:typeof next==='string'&&Date.parse(next)>=Date.parse(today)-730*day&&next<yesterday?next:new Date(Date.parse(yesterday)-day).toISOString().slice(0,10);
 const start=recent?target:new Date(Math.max(Date.parse(today)-730*day,Date.parse(target)-6*day)).toISOString().slice(0,10);
 const date=target.replace(/-/g,'');
 try{
 const data=await fetchCompetitionHistory(league,start.replace(/-/g,''),date,{now,fetcher});
 const rows=new Map((old?.matches||[]).filter(m=>Date.parse(m.date)>=now-730*day).map(m=>[m.providerId,m]));
 for(const m of data.matches){const prior=rows.get(m.providerId);if(prior&&JSON.stringify(prior)!==JSON.stringify(m))throw Error('Historical result conflict');rows.set(m.providerId,m)}
 const matches=[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-3000);
 const latestCollected=recent?target:old.latestCollected;
 const nextBackfillDate=recent?old?.nextBackfillDate||new Date(Date.parse(target)-day).toISOString().slice(0,10):new Date(Date.parse(start)-day).toISOString().slice(0,10);
 await env.LIVE_CACHE.put(key,JSON.stringify({...data,matches,latestCollected,nextBackfillDate}),{expirationTtl:604800});
 await env.LIVE_CACHE.put('expanded-history-status:'+league,JSON.stringify({league,state:'collecting',lastCollectionState:data.state,lastTargetDate:target,lastWindowStart:start,lastCollectedCount:data.matches.length,matches:matches.length,checkedAt:new Date(now).toISOString(),latestCollected,nextBackfillDate,modelEnabled:false}),{expirationTtl:604800});
 return {state:'completed',processedCount:data.matches.length};
 }catch(error){await env.LIVE_CACHE.put('expanded-history-status:'+league,JSON.stringify({league,state:'failed',matches:old?.matches?.length||0,checkedAt:new Date(now).toISOString(),error:String(error.message).slice(0,150),modelEnabled:false}),{expirationTtl:604800});return {state:'failed'};}
}
export async function expandedHistoryHealth(env){return Promise.all(expandedHistory.map(async league=>await env.LIVE_CACHE.get('expanded-history-status:'+league,'json').catch(()=>null)||{league,state:'waiting',matches:0,modelEnabled:false}));}
