import {parseLive,feedLeagues} from './live.mjs';
export const expandedHistory=Object.freeze(['Saudi Pro League','CAF Champions League','CAF Confederation Cup','Africa Cup of Nations','UEFA Champions League','UEFA Europa League','UEFA Conference League','FA Cup']);
function sameHistoricalResult(a,b){return ['league','providerId','date','home','away','homeGoals','awayGoals'].every(key=>a[key]===b[key]);}
export function historicalScoreboardURL(league,start,end){
 if(!expandedHistory.includes(league))throw Error('Unsupported competition');
 const id=feedLeagues.find(([name])=>name===league)?.[1];
 if(!id||!/^\d{8}$/.test(start)||start!==end)throw Error('ESPN scoreboard requests require one date');
 const year=Number(start.slice(0,4)),month=Number(start.slice(4,6)),dayOfMonth=Number(start.slice(6,8));
 const date=new Date(Date.UTC(year,month-1,dayOfMonth));
 if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==dayOfMonth)throw Error('Invalid historical date');
 return 'https://site.api.espn.com/apis/site/v2/sports/soccer/'+id+'/scoreboard?dates='+start+'&limit=500';
}
export function parseCompetitionHistory(payload,league,now=Date.now()){
 if(!expandedHistory.includes(league))throw Error('Unsupported competition');
 const rows=new Map();
 for(const m of parseLive(payload,league)){
 if(m.status!=='finished'||!m.regulationFinal||!m.providerId||Date.parse(m.kickoff)>=now||!Array.isArray(m.score)||m.score.some(n=>!Number.isInteger(n)||n<0||n>30)||m.home===m.away)continue;
 const row={league,providerId:m.providerId,date:m.kickoff.slice(0,10),home:m.home,away:m.away,homeProviderTeamId:m.homeProviderTeamId,awayProviderTeamId:m.awayProviderTeamId,neutralSite:m.neutralSite,stage:m.stage||null,season:m.season,homeGoals:m.score[0],awayGoals:m.score[1]};
 if(rows.has(m.providerId)&&!sameHistoricalResult(rows.get(m.providerId),row))throw Error('Conflicting historical result');
 rows.set(m.providerId,row);
 }
 return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export async function fetchCompetitionHistory(league,start,end,{fetcher=fetch,now=Date.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(!expandedHistory.includes(league)||!/^\d{8}$/.test(start)||!/^\d{8}$/.test(end))throw Error('Invalid historical window');
 const parseDate=code=>{const y=Number(code.slice(0,4)),m=Number(code.slice(4,6)),d=Number(code.slice(6,8)),ts=Date.UTC(y,m-1,d);return new Date(ts).toISOString().slice(0,10)===code.slice(0,4)+'-'+code.slice(4,6)+'-'+code.slice(6,8)?ts:NaN};
 const from=parseDate(start),to=parseDate(end);
 if(!Number.isFinite(from)||!Number.isFinite(to)||from>to||to-from>6*day)throw Error('Historical window must span one to seven valid dates');
 const dates=[];for(let timestamp=from;timestamp<=to;timestamp+=day)dates.push(new Date(timestamp).toISOString().slice(0,10).replace(/-/g,''));
 const sources=dates.map(date=>historicalScoreboardURL(league,date,date));
 const payloads=await Promise.all(sources.map(async source=>{
  for(let attempt=0;attempt<3;attempt++){
   let response;
   try{response=await fetcher(source,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json','User-Agent':'Touchline/1.0'}})}catch(error){if(attempt===2)throw Error('Historical scoreboard fetch failed: '+String(error?.message||error).slice(0,160));await sleep(250*2**attempt);continue}
   if(!response.ok){
    const detail=(await response.text()).replace(/\s+/g,' ').slice(0,200);
    const message='Historical scoreboard HTTP '+response.status+(detail?': '+detail:'');
    if((response.status!==429&&response.status<500)||attempt===2)throw Error(message);
    await sleep(250*2**attempt);continue;
   }
   const payload=await response.json();
   if(!Array.isArray(payload?.events))throw Error('Invalid historical scoreboard payload');
   if(payload.events.length>=500)throw Error('Historical window may be truncated');
   return payload;
  }
  throw Error('Historical scoreboard retries exhausted');
 }));
 const payload={events:payloads.flatMap(result=>result.events)};
 const matches=parseCompetitionHistory(payload,league,now);
 return {league,source:sources[0],sources,retrievedAt:new Date(now).toISOString(),matches,state:matches.length?'collected':'empty',modelEnabled:false};
}

const day=86400000;
export async function syncExpandedHistory(env,now=Date.now(),fetcher=fetch){
 const slot=Math.floor(now/60000);if(slot%30!==0)return {state:'waiting'};
 const league=expandedHistory[Math.floor(slot/30)%expandedHistory.length],key='expanded-history:'+league;
 const statusKey='expanded-history-status:'+league,priorStatus=await env.LIVE_CACHE.get(statusKey,'json');
 const old=await env.LIVE_CACHE.get(key,'json');
 if(old&&now-Date.parse(old.retrievedAt)<1200000)return {state:'cached'};
 if(Number.isFinite(Date.parse(priorStatus?.retryAt))&&Date.parse(priorStatus.retryAt)>now)return {state:'waiting',skipReason:'provider-backoff',nextScheduledAt:priorStatus.retryAt};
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
 for(const m of data.matches){const prior=rows.get(m.providerId);if(prior&&!sameHistoricalResult(prior,m))throw Error('Historical result conflict');rows.set(m.providerId,prior?{...prior,...m}:m)}
 const matches=[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-3000);
 const latestCollected=recent?target:old.latestCollected;
 const nextBackfillDate=recent?old?.nextBackfillDate||new Date(Date.parse(target)-day).toISOString().slice(0,10):new Date(Date.parse(start)-day).toISOString().slice(0,10);
 await env.LIVE_CACHE.put(key,JSON.stringify({...data,matches,latestCollected,nextBackfillDate}),{expirationTtl:604800});
 await env.LIVE_CACHE.put(statusKey,JSON.stringify({league,state:'collecting',lastCollectionState:data.state,lastTargetDate:target,lastWindowStart:start,lastCollectedCount:data.matches.length,processedRecords:data.matches.length,matches:matches.length,checkedAt:new Date(now).toISOString(),lastSuccessfulProcessing:new Date(now).toISOString(),latestCollected,nextBackfillDate,consecutiveFailures:0,failureReason:null,retryAt:null,recoveryState:priorStatus?.consecutiveFailures?'recovered':null,nextScheduledAt:new Date(now+expandedHistory.length*30*60000).toISOString(),modelEnabled:false}),{expirationTtl:604800});
 return {state:'completed',processedCount:data.matches.length};
 }catch(error){const consecutiveFailures=(priorStatus?.consecutiveFailures||0)+1,retryMs=Math.min(24*3600000,2*3600000*2**Math.min(consecutiveFailures-1,3)),failureReason=String(error?.message||error).slice(0,220);await env.LIVE_CACHE.put(statusKey,JSON.stringify({league,state:'failed',matches:old?.matches?.length||0,checkedAt:new Date(now).toISOString(),failureReason,error:failureReason,consecutiveFailures,retryAt:new Date(now+retryMs).toISOString(),recoveryState:'retry-scheduled',nextScheduledAt:new Date(now+retryMs).toISOString(),modelEnabled:false}),{expirationTtl:604800});return {state:'failed',failureReason,nextScheduledAt:new Date(now+retryMs).toISOString()};}
}
export async function expandedHistoryHealth(env){return Promise.all(expandedHistory.map(async league=>await env.LIVE_CACHE.get('expanded-history-status:'+league,'json').catch(()=>null)||{league,state:'waiting',matches:0,modelEnabled:false}));}
