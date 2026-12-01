import {parseLive,feedLeagues} from './live.mjs';
import {recordHistoryRevision} from './history-revision.mjs';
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

const day=86400000,slotDuration=30*60000;
export const historyLookbackDays=Object.freeze({'Saudi Pro League':730,'CAF Champions League':1095,'CAF Confederation Cup':1095,'Africa Cup of Nations':1825,'UEFA Champions League':730,'UEFA Europa League':730,'UEFA Conference League':730,'FA Cup':730});
const isoDay=value=>new Date(value).toISOString().slice(0,10);
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(Date.parse(value)).toISOString().slice(0,10)===value;
const daysInclusive=(start,end)=>Math.max(0,Math.floor((Date.parse(end)-Date.parse(start))/day)+1);
function nextLeagueSlot(league,now){
 let slot=Math.floor(now/slotDuration)+1;
 const index=expandedHistory.indexOf(league),offset=(index-slot%expandedHistory.length+expandedHistory.length)%expandedHistory.length;
 slot+=offset;
 return new Date(slot*slotDuration).toISOString();
}
function freshness(lastSuccess,now){
 const age=Date.parse(lastSuccess||'');
 const ageMs=now-age,expectedIntervalSeconds=expandedHistory.length*30*60;
 return {state:Number.isFinite(ageMs)&&ageMs>=0?ageMs<=expectedIntervalSeconds*1.5?'healthy':'stale':'unavailable',ageSeconds:Number.isFinite(ageMs)&&ageMs>=0?Math.floor(ageMs/1000):null,expectedIntervalSeconds};
}
export async function syncExpandedHistory(env,now=Date.now(),fetcher=fetch){
 const slot=Math.floor(now/slotDuration),minuteSlot=Math.floor(now/60000);
 if(minuteSlot%30!==0)return {state:'waiting',skipReason:'not-collection-slot',nextScheduledAt:new Date((slot+1)*slotDuration).toISOString()};
 const league=expandedHistory[slot%expandedHistory.length],key='expanded-history:'+league;
 const statusKey='expanded-history-status:'+league,priorStatus=await env.LIVE_CACHE.get(statusKey,'json');
 const old=await env.LIVE_CACHE.get(key,'json');
 const backfillInitialized=validDay(old?.backfillStartDate)&&validDay(old?.backfillEndDate)&&validDay(old?.nextBackfillDate);
 if(old&&backfillInitialized&&now-Date.parse(old.retrievedAt)<1200000)return {state:'cached',skipReason:'history-cache-fresh',nextScheduledAt:nextLeagueSlot(league,now)};
 if(Number.isFinite(Date.parse(priorStatus?.retryAt))&&Date.parse(priorStatus.retryAt)>now)return {state:'waiting',skipReason:'provider-backoff',nextScheduledAt:priorStatus.retryAt};
 const today=isoDay(now),yesterday=isoDay(Date.parse(today)-day),lookbackDays=historyLookbackDays[league];
 const backfillStartDate=validDay(old?.backfillStartDate)?old.backfillStartDate:isoDay(Date.parse(today)-lookbackDays*day);
 const backfillEndDate=validDay(old?.backfillEndDate)?old.backfillEndDate:isoDay(Date.parse(yesterday)-day);
 const backfillDatesTotal=daysInclusive(backfillStartDate,backfillEndDate);
 const cursor=validDay(old?.nextBackfillDate)?old.nextBackfillDate:backfillEndDate;
 const lastRecent=validDay(old?.latestCollected)&&Date.parse(old.latestCollected)<=Date.parse(yesterday)?old.latestCollected:null;
 const recent=!lastRecent||Date.parse(lastRecent)<Date.parse(yesterday);
 if(!recent&&Date.parse(cursor)<Date.parse(backfillStartDate)){
  const completed={...priorStatus,league,state:'complete',backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed:backfillDatesTotal,backfillDatesRemaining:0,backfillProgress:1,backfillComplete:true,checkedAt:new Date(now).toISOString(),nextScheduledAt:nextLeagueSlot(league,now),freshness:freshness(priorStatus?.lastSuccessfulProcessing||old?.retrievedAt,now),modelEnabled:false};
  await env.LIVE_CACHE.put(statusKey,JSON.stringify(completed),{expirationTtl:604800});
  return {state:'waiting',skipReason:'historical-backfill-complete',nextScheduledAt:completed.nextScheduledAt};
 }
 const recentStart=lastRecent?isoDay(Math.max(Date.parse(backfillStartDate),Date.parse(lastRecent)+day)):yesterday;
 const start=recent?recentStart:isoDay(Math.max(Date.parse(backfillStartDate),Date.parse(cursor)-6*day));
 const target=recent?isoDay(Math.min(Date.parse(yesterday),Date.parse(start)+6*day)):cursor;
 const date=target.replace(/-/g,''),checkedAt=new Date(now).toISOString();
 try{
  const data=await fetchCompetitionHistory(league,start.replace(/-/g,''),date,{now,fetcher});
  const rows=new Map((old?.matches||[]).filter(m=>validDay(m.date)&&Date.parse(m.date)>=now-lookbackDays*day).map(m=>[m.providerId,m]));
  for(const m of data.matches){const prior=rows.get(m.providerId);if(prior&&!sameHistoricalResult(prior,m))throw Error('Historical result conflict');rows.set(m.providerId,prior?{...prior,...m}:m)}
  const matches=[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-3000);
  const latestCollected=recent?target:lastRecent||old?.latestCollected||null;
  const backfillOverlap=recent&&Date.parse(cursor)>=Date.parse(start)&&Date.parse(cursor)<=Date.parse(target);
  const nextBackfillDate=recent?(backfillOverlap?isoDay(Date.parse(start)-day):cursor):isoDay(Date.parse(start)-day);
  const backfillDatesRemaining=Date.parse(nextBackfillDate)>=Date.parse(backfillStartDate)?daysInclusive(backfillStartDate,nextBackfillDate):0;
  const backfillDatesProcessed=Math.max(0,backfillDatesTotal-backfillDatesRemaining);
  const backfillComplete=backfillDatesRemaining===0;
  const checkpoint={from:start,to:target,dates:data.sources.length,matches:data.matches.length,state:data.state,checkedAt};
  const checkpoints=[...(old?.checkpoints||[]),checkpoint].slice(-40);
  const saved={...data,matches,latestCollected,nextBackfillDate,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:backfillDatesTotal?backfillDatesProcessed/backfillDatesTotal:1,backfillComplete,checkpoints};
  await env.LIVE_CACHE.put(key,JSON.stringify(saved),{expirationTtl:604800});
  await recordHistoryRevision(env,league,'expanded',data.retrievedAt);
  const status={league,source:'ESPN',state:backfillComplete?'complete':'collecting',lastCollectionState:data.state,lastTargetDate:target,lastWindowStart:start,lastCollectedCount:data.matches.length,processedRecords:data.matches.length,lastAttemptProcessedRecords:data.matches.length,matches:matches.length,checkedAt,lastCheck:checkedAt,lastSuccessfulCheck:checkedAt,lastSuccessfulProcessing:checkedAt,latestCollected,nextBackfillDate,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:saved.backfillProgress,backfillComplete,lastWindow:checkpoint,checkpoints,consecutiveFailures:0,failureReason:null,error:null,retryAt:null,recoveryState:priorStatus?.consecutiveFailures?'recovered':null,nextScheduledAt:nextLeagueSlot(league,now),freshness:freshness(checkedAt,now),seasonMatches:Object.fromEntries([...new Set(matches.map(match=>match.season).filter(Number.isInteger))].sort().map(season=>[season,matches.filter(match=>match.season===season).length])),modelEnabled:false};
  await env.LIVE_CACHE.put(statusKey,JSON.stringify(status),{expirationTtl:604800});
  return {state:'completed',processedCount:data.matches.length,nextScheduledAt:status.nextScheduledAt};
 }catch(error){
  const consecutiveFailures=(priorStatus?.consecutiveFailures||0)+1,retryMs=Math.min(24*3600000,2*3600000*2**Math.min(consecutiveFailures-1,3)),failureReason=String(error?.message||error).slice(0,220),retryAt=new Date(now+retryMs).toISOString();
  const backfillDatesRemaining=validDay(cursor)&&validDay(backfillStartDate)&&Date.parse(cursor)>=Date.parse(backfillStartDate)?daysInclusive(backfillStartDate,cursor):0;
  const backfillDatesProcessed=Math.max(0,backfillDatesTotal-backfillDatesRemaining);
  await env.LIVE_CACHE.put(statusKey,JSON.stringify({...priorStatus,league,source:'ESPN',state:'failed',matches:old?.matches?.length||0,processedRecords:0,lastAttemptProcessedRecords:0,checkedAt,lastSuccessfulProcessing:priorStatus?.lastSuccessfulProcessing||old?.retrievedAt||null,failureReason,error:failureReason,consecutiveFailures,retryAt,recoveryState:'retry-scheduled',nextScheduledAt:retryAt,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:backfillDatesTotal?backfillDatesProcessed/backfillDatesTotal:0,backfillComplete:backfillDatesRemaining===0,freshness:freshness(priorStatus?.lastSuccessfulProcessing||old?.retrievedAt,now),modelEnabled:false}),{expirationTtl:604800});
  return {state:'failed',failureReason,nextScheduledAt:retryAt};
 }
}
export async function expandedHistoryHealth(env,now=Date.now()){
 return Promise.all(expandedHistory.map(async league=>{
  const status=await env.LIVE_CACHE.get('expanded-history-status:'+league,'json');
  const data=await env.LIVE_CACHE.get('expanded-history:'+league,'json');
  const lastSuccessfulProcessing=status?.lastSuccessfulProcessing||data?.retrievedAt||null;
  const today=isoDay(now),backfillStartDate=status?.backfillStartDate||data?.backfillStartDate||isoDay(Date.parse(today)-historyLookbackDays[league]*day),backfillEndDate=status?.backfillEndDate||data?.backfillEndDate||isoDay(Date.parse(today)-2*day),backfillDatesTotal=status?.backfillDatesTotal??data?.backfillDatesTotal??daysInclusive(backfillStartDate,backfillEndDate),cursor=status?.nextBackfillDate||data?.nextBackfillDate||backfillEndDate,backfillDatesRemaining=status?.backfillDatesRemaining??data?.backfillDatesRemaining??(Date.parse(cursor)>=Date.parse(backfillStartDate)?daysInclusive(backfillStartDate,cursor):0),backfillDatesProcessed=status?.backfillDatesProcessed??data?.backfillDatesProcessed??Math.max(0,backfillDatesTotal-backfillDatesRemaining);
  return {...status,league,source:'ESPN',state:status?.state||'waiting',matches:status?.matches??data?.matches?.length??0,lastSuccessfulProcessing,lastCheck:status?.lastCheck||status?.checkedAt||null,latestCollected:status?.latestCollected||data?.latestCollected||null,nextBackfillDate:cursor,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:status?.backfillProgress??data?.backfillProgress??(backfillDatesTotal?backfillDatesProcessed/backfillDatesTotal:1),backfillComplete:status?.backfillComplete??data?.backfillComplete??backfillDatesRemaining===0,lastWindow:status?.lastWindow||data?.checkpoints?.at(-1)||null,checkpoints:status?.checkpoints||data?.checkpoints||[],nextScheduledAt:status?.nextScheduledAt||nextLeagueSlot(league,now),freshness:freshness(lastSuccessfulProcessing,now),modelEnabled:false};
 }));
}
