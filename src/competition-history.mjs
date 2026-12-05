import {stageHistoricalResults} from './history-import.mjs';
import {parseLive,feedLeagues} from './live.mjs';
import {recordHistoryRevision} from './history-revision.mjs';
import {readSnapshot,scheduleCacheKey} from './schedule-cache.mjs';
export const expandedHistory=Object.freeze(["Premier League","La Liga","Bundesliga","Serie A","Ligue 1","Eredivisie","Primeira Liga","EFL Championship","Scottish Premiership","Belgian Pro League","Turkish Super Lig","Greek Super League","Swiss Super League","Austrian Bundesliga","Polish Ekstraklasa","Danish Superliga","Norwegian Eliteserien","Swedish Allsvenskan","Czech First League","Croatian HNL","Ukrainian Premier League","Russian Premier League","FA Cup","EFL Cup","Copa del Rey","Coppa Italia","DFB Pokal","Coupe de France","KNVB Beker","Taca de Portugal","Turkiye Kupasi","Scottish Cup","Belgian Cup","UEFA Champions League","UEFA Europa League","UEFA Conference League","UEFA Nations League","UEFA European Championship","FIFA World Cup","FIFA U-17 World Cup","FIFA U-20 World Cup","Copa Libertadores","Copa Sudamericana","AFC Asian Cup","CAF Champions League","CAF Confederation Cup","Africa Cup of Nations","Saudi Pro League","Kings Cup","MLS","Liga MX","Argentine Liga Profesional","Brasileirao","J1 League","K League 1","A-League","Egyptian Premier League","South African PSL"]);
function sameHistoricalResult(a,b){return ['league','providerId','date','home','away','homeGoals','awayGoals'].every(key=>a[key]===b[key]);}
const day=86400000,slotDuration=5*60000,maxConcurrentRequests=3,maxDateWindow=3,emptyRecheckMs=30*day;
// Registry-discovered competitions join the rotation as [name, slug] pairs; the
// frozen base list always stays collected so existing coverage never regresses.
const extraSlug=(league,extraLeagues)=>{const hit=(extraLeagues||[]).find(([name])=>name===league);return hit?hit[1]:null;};
const supportedLeague=(league,extraLeagues=[])=>expandedHistory.includes(league)||extraSlug(league,extraLeagues)!==null;
const rotationLeagues=extraLeagues=>expandedHistory.concat((extraLeagues||[]).filter(([name])=>!expandedHistory.includes(name)).map(([name])=>name));
const requestBudgets=Object.freeze(Object.fromEntries(expandedHistory.map(league=>[league,league==='Africa Cup of Nations'?1:3])));
export const historyCollectionPolicy=Object.freeze({slotMinutes:5,maxConcurrentRequests,maxDateWindow,requestBudgets});
const isoDay=value=>new Date(value).toISOString().slice(0,10);
const dateCode=value=>value.replace(/-/g,'');
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(Date.parse(value)).toISOString().slice(0,10)===value;
const daysInclusive=(start,end)=>Math.max(0,Math.floor((Date.parse(end)-Date.parse(start))/day)+1);
const addDays=(value,count)=>isoDay(Date.parse(value)+count*day);
const seasonStartYear=value=>{const [year,month]=value.split('-').map(Number);return month>=7?year:year-1};

export function nextLeagueSlot(league,now,priorities=null,extraLeagues=[]){
 let slot=Math.floor(now/slotDuration)+1;
 const rotation=rotationLeagues(extraLeagues);
 // Background slots (odd quarter-slots, or every slot when no priorities) rotate
 // through every league: the index advances once per two background slots so
 // each competition is guaranteed a visit even while cup fixtures hold the
 // priority slots.
 const searchLimit=rotation.length*4+4*(priorities?priorities.length:1)+8;
 for(let offset=0;offset<searchLimit;offset++,slot++){
  const background=rotation[Math.floor(slot/2)%rotation.length],selected=priorities&&priorities.length&&(slot%4===0||slot%4===2)?priorities[slot%priorities.length]:background;
  if(selected===league)return new Date(slot*slotDuration).toISOString();
 }
 return new Date(slot*slotDuration).toISOString();
}

function freshness(lastSuccess,now,expectedIntervalSeconds){
 const age=Date.parse(lastSuccess||'');
 const ageMs=now-age;
 return {state:Number.isFinite(ageMs)&&ageMs>=0?ageMs<=expectedIntervalSeconds*1000*1.5?'healthy':'stale':'unavailable',ageSeconds:Number.isFinite(ageMs)&&ageMs>=0?Math.floor(ageMs/1000):null,expectedIntervalSeconds};
}

function parseCalendar(payload,league,now,extraLeagues=[]){
 const id=extraSlug(league,extraLeagues)||feedLeagues.find(([name])=>name===league)?.[1];
 const meta=payload?.leagues?.find(item=>item.slug===id||item.abbreviation===league||item.name===league);
 if(!meta)return null;
 const calendar=meta.calendar;
 const exactDates=meta.calendarType==='day'&&meta.calendarIsWhitelist===true&&Array.isArray(calendar)&&calendar.every(value=>typeof value==='string')
  ?[...new Set(calendar.map(value=>value.slice(0,10)).filter(validDay))].sort()
  :null;
 return {season:Number.isInteger(meta.season?.year)?meta.season.year:null,type:meta.calendarType||null,whitelist:meta.calendarIsWhitelist===true,exactDates,startDate:meta.calendarStartDate||null,endDate:meta.calendarEndDate||null,checkedAt:new Date(now).toISOString(),source:'ESPN'};
}

function retryDelay(response,attempt){
 const value=response.headers.get('Retry-After');
 if(value){
  const seconds=Number(value),timestamp=Date.parse(value);
  const requested=Number.isFinite(seconds)?seconds*1000:Number.isFinite(timestamp)?timestamp-Date.now():0;
  if(requested>0)return Math.min(24*60*60*1000,requested);
 }
 return Math.min(8000,500*2**attempt);
}

async function collectionPriority(env,slot,now,extraLeagues=[]){
 const cached=await env.LIVE_CACHE.get(scheduleCacheKey,'json').catch(()=>null);
 const snapshot=readSnapshot(cached,now);
 const counts=new Map(),deadlines=new Map();
 for(const match of snapshot.matches){
  const deadline=Date.parse(match.kickoff);
  if(!supportedLeague(match.league,extraLeagues)||match.status!=='upcoming'||!Number.isFinite(deadline)||deadline<=now||(!match.analysisPending&&match.verification?.passed===true&&!match.predictionReason))continue;
  counts.set(match.league,(counts.get(match.league)||0)+1);
  deadlines.set(match.league,Math.min(deadlines.get(match.league)||Infinity,deadline));
 }
 const priorities=[...counts.keys()].sort((a,b)=>deadlines.get(a)-deadlines.get(b)||(counts.get(b)-counts.get(a))||a.localeCompare(b));
 // Cups with pending evidence keep the even quarter-slots; the odd quarter-slots
 // rotate through every league so domestic backfills cannot be starved.
 const background=rotationLeagues(extraLeagues)[Math.floor(slot/2)%rotationLeagues(extraLeagues).length],priorityTurn=priorities.length>0&&(slot%4===0||slot%4===2);
 const league=priorityTurn?priorities[slot%priorities.length]:background;
 const pendingFixtures=counts.get(league)||0;
 const budget=league==='Africa Cup of Nations'?1:pendingFixtures>=10?3:pendingFixtures>0?2:1;
 return {league,budget,pendingFixtures,nextDeadline:Number.isFinite(deadlines.get(league))?new Date(deadlines.get(league)).toISOString():null,prioritySource:snapshot.state,priorities};
}

async function mapConcurrent(items,limit,work){
 const output=new Array(items.length);
 let cursor=0;
 const workers=Array.from({length:Math.min(limit,items.length)},async()=>{
  while(cursor<items.length){
   const index=cursor++;
   output[index]=await work(items[index],index);
  }
 });
 await Promise.all(workers);
 return output;
}

export function historicalScoreboardURL(league,start,end,extraLeagues=[]){
 if(!supportedLeague(league,extraLeagues))throw Error('Unsupported competition');
 const id=extraSlug(league,extraLeagues)||feedLeagues.find(([name])=>name===league)?.[1];
 if(!id||!/^\d{8}$/.test(start)||start!==end)throw Error('ESPN scoreboard requests require one date');
 const year=Number(start.slice(0,4)),month=Number(start.slice(4,6)),dayOfMonth=Number(start.slice(6,8));
 const date=new Date(Date.UTC(year,month-1,dayOfMonth));
 if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==dayOfMonth)throw Error('Invalid historical date');
 return 'https://site.api.espn.com/apis/site/v2/sports/soccer/'+id+'/scoreboard?dates='+start+'&limit=500';
}
export function parseCompetitionHistory(payload,league,now=Date.now(),extraLeagues=[]){
 if(!supportedLeague(league,extraLeagues))throw Error('Unsupported competition');
 const rows=new Map();
 for(const m of parseLive(payload,league)){
 if(m.status!=='finished'||!m.regulationFinal||!m.providerId||Date.parse(m.kickoff)>=now||!Array.isArray(m.score)||m.score.some(n=>!Number.isInteger(n)||n<0||n>30)||m.home===m.away)continue;
 const date=m.kickoff.slice(0,10),url=historicalScoreboardURL(league,date.replace(/-/g,''),date.replace(/-/g,''),extraLeagues);
 const row={league,providerId:m.providerId,date,home:m.home,away:m.away,homeProviderTeamId:m.homeProviderTeamId,awayProviderTeamId:m.awayProviderTeamId,neutralSite:m.neutralSite,stage:m.stage||null,season:m.season,homeGoals:m.score[0],awayGoals:m.score[1],provenance:{provider:'ESPN',url,recordId:String(m.providerId),retrievedAt:new Date(now).toISOString()}};
 if(rows.has(m.providerId)&&!sameHistoricalResult(rows.get(m.providerId),row))throw Error('Conflicting historical result');
 rows.set(m.providerId,row);
 }
 return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export async function fetchCompetitionHistory(league,start,end,{fetcher=fetch,now=Date.now(),sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={},extraLeagues=[]){
 if(!supportedLeague(league,extraLeagues)||!/^\d{8}$/.test(start)||!/^\d{8}$/.test(end))throw Error('Invalid historical window');
 const parseDate=code=>{const y=Number(code.slice(0,4)),m=Number(code.slice(4,6)),d=Number(code.slice(6,8)),ts=Date.UTC(y,m-1,d);return new Date(ts).toISOString().slice(0,10)===code.slice(0,4)+'-'+code.slice(4,6)+'-'+code.slice(6,8)?ts:NaN};
 const from=parseDate(start),to=parseDate(end);
 if(!Number.isFinite(from)||!Number.isFinite(to)||from>to||to-from>6*day)throw Error('Historical window must span one to seven valid dates');
 const dates=[];for(let timestamp=from;timestamp<=to;timestamp+=day)dates.push(new Date(timestamp).toISOString().slice(0,10).replace(/-/g,''));
 const sources=dates.map(date=>historicalScoreboardURL(league,date,date,extraLeagues));
 let requestAttempts=0,responseBytes=0;
 const results=await mapConcurrent(dates,maxConcurrentRequests,async(date,index)=>{
  const source=sources[index];
  for(let attempt=0;attempt<3;attempt++){
   requestAttempts++;
   let response;
   try{response=await fetcher(source,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json','User-Agent':'Touchline/1.0'}})}
   catch(error){
    if(attempt===2)return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:'failed',error:'Historical scoreboard fetch failed: '+String(error?.message||error).slice(0,160),requestAttempts:attempt+1};
    await sleep(500*2**attempt);continue;
   }
   if(!response.ok){
    const body=await response.text();responseBytes+=new TextEncoder().encode(body).length;
    const detail=body.replace(/\s+/g,' ').slice(0,200);
    const message='Historical scoreboard HTTP '+response.status+(detail?': '+detail:'');
    const delay=retryDelay(response,attempt);
    if(response.status===429&&attempt<2&&response.headers.has('Retry-After')&&delay>=30000)return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:'rate-limited',error:message,retryAfterMs:delay,requestAttempts:attempt+1};
    if((response.status===408||response.status===429||response.status>=500)&&attempt<2){await sleep(delay);continue}
    return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:response.status===400||response.status===401||response.status===403||response.status===404?'unavailable':'failed',error:message,requestAttempts:attempt+1};
   }
   let text,payload;
   try{text=await response.text();responseBytes+=new TextEncoder().encode(text).length;payload=JSON.parse(text)}
   catch(error){return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:'failed',error:'Invalid historical scoreboard JSON: '+String(error?.message||error).slice(0,120),requestAttempts:attempt+1}}
   if(!Array.isArray(payload?.events))return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:'failed',error:'Invalid historical scoreboard payload',requestAttempts:attempt+1};
   if(payload.events.length>=500)return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:'failed',error:'Historical date may be truncated',requestAttempts:attempt+1};
   const matches=parseCompetitionHistory(payload,league,now,extraLeagues),calendar=parseCalendar(payload,league,now,extraLeagues);
   const staged=stageHistoricalResults(matches.map(m=>({...m,status:'finished',regulationFinal:true,recordId:String(m.providerId)})),{league,source,now});
   if(staged.rejected.length||staged.duplicates)return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:'failed',error:'Historical staging integrity check failed',requestAttempts:attempt+1};
   return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:matches.length?'collected':'empty',matches,calendar,requestAttempts:attempt+1};
  }
  return {date:date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6,8),state:'failed',error:'Historical scoreboard retries exhausted',requestAttempts:3};
 });
 const matches=results.flatMap(result=>result.matches||[]);
 const calendars=Object.fromEntries(results.filter(result=>Number.isInteger(result.calendar?.season)).map(result=>[result.calendar.season,result.calendar]));
 return {league,source:'ESPN',sources,retrievedAt:new Date(now).toISOString(),matches,dateResults:results,calendars,requestAttempts,responseBytes,state:results.some(result=>['failed','unavailable','rate-limited'].includes(result.state))?'partial':matches.length?'collected':'empty',modelEnabled:false};
}

export const historyLookbackDays=Object.freeze({'Premier League':730,'La Liga':730,'Bundesliga':730,'Serie A':730,'Ligue 1':730,'Eredivisie':730,'Primeira Liga':730,'EFL Championship':730,'Scottish Premiership':730,'Belgian Pro League':730,'Turkish Super Lig':730,'Greek Super League':730,'Swiss Super League':730,'Austrian Bundesliga':730,'Polish Ekstraklasa':730,'Danish Superliga':730,'Norwegian Eliteserien':730,'Swedish Allsvenskan':730,'Czech First League':730,'Croatian HNL':730,'Ukrainian Premier League':730,'Russian Premier League':730,'FA Cup':730,'EFL Cup':730,'Copa del Rey':730,'Coppa Italia':730,'DFB Pokal':730,'Coupe de France':730,'KNVB Beker':730,'Taca de Portugal':730,'Turkiye Kupasi':730,'Scottish Cup':730,'Belgian Cup':730,'UEFA Champions League':730,'UEFA Europa League':730,'UEFA Conference League':730,'UEFA Nations League':730,'UEFA European Championship':730,'FIFA World Cup':730,'FIFA U-17 World Cup':730,'FIFA U-20 World Cup':730,'Copa Libertadores':730,'Copa Sudamericana':730,'AFC Asian Cup':730,'CAF Champions League':1095,'CAF Confederation Cup':1095,'Africa Cup of Nations':1825,'Saudi Pro League':730,'Kings Cup':730,'MLS':730,'Liga MX':730,'Argentine Liga Profesional':730,'Brasileirao':730,'J1 League':730,'K League 1':730,'A-League':730,'Egyptian Premier League':730,'South African PSL':730});
const acceptedDateStates=new Set(['collected','empty','calendar-skip']);
function needsRequest(coverage,date,calendar,now){
 if(calendar?.type==='day'&&calendar.whitelist&&Array.isArray(calendar.exactDates)&&!calendar.exactDates.includes(date)){
  coverage[date]={state:'calendar-skip',checkedAt:calendar.checkedAt,source:'ESPN season calendar',recheckAt:new Date(now+7*day).toISOString()};
  return false;
 }
 const prior=coverage[date];
 if(prior?.state==='collected')return false;
 if(prior?.state==='empty'&&Date.parse(prior.recheckAt||'')>now)return false;
 if(prior?.state==='calendar-skip'&&!(calendar?.type==='day'&&calendar.whitelist&&calendar.exactDates?.includes(date))&&Date.parse(prior.recheckAt||'')>now)return false;
 if(['failed','unavailable','rate-limited'].includes(prior?.state)&&Date.parse(prior.retryAt||'')>now)return false;
 return true;
}

function chooseDates(coverage,calendars,start,end,budget,now,ascending=true){
 const dates=[];
 let current=start;
 while((ascending?Date.parse(current)<=Date.parse(end):Date.parse(current)>=Date.parse(end))&&dates.length<budget){
  const date=current,calendar=calendars[seasonStartYear(date)];
  if(needsRequest(coverage,date,calendar,now))dates.push(date);
  current=addDays(current,ascending?1:-1);
 }
 return dates;
}

function processedDates(coverage,start,end){
 return Object.entries(coverage).filter(([date,item])=>date>=start&&date<=end&&acceptedDateStates.has(item.state)).length;
}

function latestContiguousDate(coverage,lastCollected,start,end){
 let current=validDay(lastCollected)?addDays(lastCollected,1):start;
 let latest=validDay(lastCollected)?lastCollected:null;
 while(Date.parse(current)<=Date.parse(end)&&acceptedDateStates.has(coverage[current]?.state)){
  latest=current;
  current=addDays(current,1);
 }
 return latest;
}

function collectionRate(coverage,now){
 const recent=Object.values(coverage).filter(item=>Date.parse(item.checkedAt||'')>=now-7*day&&Date.parse(item.checkedAt||'')<=now&&acceptedDateStates.has(item.state)&&item.state!=='calendar-skip');
 if(recent.length<2)return {datesPerDay:null,sampleDays:0};
 const earliest=Math.min(...recent.map(item=>Date.parse(item.checkedAt)));
 const sampleDays=Math.min(7,(now-earliest)/day);
 return {datesPerDay:sampleDays>=0.25?recent.length/sampleDays:null,sampleDays};
}

function dateRetryAt(result,prior,now){
 if(result.state==='rate-limited')return new Date(now+Math.max(30000,result.retryAfterMs||0)).toISOString();
 const failures=(prior?.consecutiveFailures||0)+1;
 const base=result.state==='unavailable'?6*3600000:15*60000;
 return new Date(now+Math.min(24*3600000,base*2**Math.min(failures-1,6))).toISOString();
}

export async function syncExpandedHistory(env,now=Date.now(),fetcher=fetch,extraLeagues=[]){
 const minuteSlot=Math.floor(now/60000);
 if(minuteSlot%historyCollectionPolicy.slotMinutes!==0)return {state:'waiting',skipReason:'not-collection-slot',nextScheduledAt:new Date((Math.floor(now/slotDuration)+1)*slotDuration).toISOString()};
 const slot=Math.floor(now/slotDuration),priority=await collectionPriority(env,slot,now,extraLeagues),league=priority.league,key='expanded-history:'+league,nextScheduledAt=nextLeagueSlot(league,now,priority.priorities,extraLeagues),rotation=rotationLeagues(extraLeagues);
 const statusKey='expanded-history-status:'+league,priorStatus=await env.LIVE_CACHE.get(statusKey,'json'),old=await env.LIVE_CACHE.get(key,'json');
 const today=isoDay(now),yesterday=addDays(today,-1),lookbackDays=historyLookbackDays[league]??730,checkedAt=new Date(now).toISOString(),started=performance.now();
 const backfillStartDate=validDay(old?.backfillStartDate)?old.backfillStartDate:addDays(today,-lookbackDays);
 const backfillEndDate=validDay(old?.backfillEndDate)?old.backfillEndDate:addDays(yesterday,-1);
 const backfillDatesTotal=daysInclusive(backfillStartDate,backfillEndDate);
 let budget=priority.budget;
 // Fresh competitions with a large unscanned window use the full bounded budget
 // so the initial two-year backfill completes weeks sooner; still at most three
 // ESPN requests per visit. AFCON keeps its single-request policy.
 const unscannedDates=Number.isFinite(old?.backfillDatesRemaining)?old.backfillDatesRemaining:backfillDatesTotal;
 if(league!=='Africa Cup of Nations'&&budget<3&&unscannedDates>200)budget=3;
 const coverage={...(old?.dateCoverage||{})},calendars={...(old?.calendars||{})};
 const recentStart=validDay(old?.latestCollected)?addDays(old.latestCollected,1):yesterday;
 let dates=Date.parse(recentStart)<=Date.parse(yesterday)?chooseDates(coverage,calendars,recentStart,yesterday,budget,now,true):[];
 let collectionType=dates.length?'recent':'backfill';
 const currentCursor=validDay(old?.nextBackfillDate)?old.nextBackfillDate:backfillEndDate;
 const legacyBackfillDates=Number.isSafeInteger(old?.legacyBackfillDates)?old.legacyBackfillDates:!Object.keys(coverage).length&&validDay(old?.nextBackfillDate)?Date.parse(old.nextBackfillDate)<Date.parse(backfillStartDate)?backfillDatesTotal:Date.parse(old.nextBackfillDate)<Date.parse(backfillEndDate)?daysInclusive(addDays(old.nextBackfillDate,1),backfillEndDate):0:0;
 if(!dates.length&&Date.parse(currentCursor)>=Date.parse(backfillStartDate)){
  const windowStart=isoDay(Math.max(Date.parse(backfillStartDate),Date.parse(addDays(currentCursor,-Math.min(maxDateWindow,budget)+1))));
  dates=chooseDates(coverage,calendars,currentCursor,windowStart,budget,now,false);
 }
 dates.sort();
 if(!dates.length){
  const latestCollected=latestContiguousDate(coverage,old?.latestCollected,recentStart,yesterday);
  let nextBackfillDate=currentCursor;
  while(validDay(nextBackfillDate)&&Date.parse(nextBackfillDate)>=Date.parse(backfillStartDate)&&acceptedDateStates.has(coverage[nextBackfillDate]?.state))nextBackfillDate=addDays(nextBackfillDate,-1);
  const legacyBackfillComplete=Date.parse(currentCursor)<Date.parse(backfillStartDate)&&!Object.keys(old?.dateCoverage||{}).length;
  const backfillDatesProcessed=legacyBackfillComplete?backfillDatesTotal:Math.min(backfillDatesTotal,processedDates(coverage,backfillStartDate,backfillEndDate)+legacyBackfillDates),backfillDatesRemaining=Math.max(0,backfillDatesTotal-backfillDatesProcessed);
  const status={...priorStatus,league,source:'ESPN',state:backfillDatesRemaining===0?'scanned':'waiting',skipReason:backfillDatesRemaining===0?'historical-backfill-complete':'no-unprocessed-dates-due',matches:old?.matches?.length||0,checkedAt,lastCheck:checkedAt,latestCollected,nextBackfillDate,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:backfillDatesTotal?backfillDatesProcessed/backfillDatesTotal:1,backfillComplete:backfillDatesRemaining===0,dataCompleteness:'not-certified-by-empty-responses',nextScheduledAt,freshness:freshness(priorStatus?.lastSuccessfulProcessing||old?.retrievedAt,now,rotation.length*4*slotDuration/1000),requestBudget:budget,pendingUpcomingFixtures:priority.pendingFixtures,nextUpcomingDeadline:priority.nextDeadline,prioritySnapshotState:priority.prioritySource,maxConcurrentRequests,modelEnabled:false};
  await env.LIVE_CACHE.put(key,JSON.stringify({...old,league,source:'ESPN',dateCoverage:coverage,calendars,legacyBackfillDates,latestCollected,nextBackfillDate,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:backfillDatesTotal?backfillDatesProcessed/backfillDatesTotal:1,backfillComplete:backfillDatesRemaining===0}),{});
  await env.LIVE_CACHE.put(statusKey,JSON.stringify(status),{});
  return {state:'skipped',league,source:'ESPN',skipReason:status.skipReason,datesProcessed:0,datesRemaining:backfillDatesRemaining,datesPerDay:priorStatus?.datesPerDay??null,estimatedCompletionDays:priorStatus?.estimatedCompletionDays??null,lastSuccessfulProcessing:priorStatus?.lastSuccessfulProcessing||old?.retrievedAt||null,nextScheduledAt:status.nextScheduledAt};
 }

 try{
  const batches=await mapConcurrent(dates,maxConcurrentRequests,date=>fetchCompetitionHistory(league,dateCode(date),dateCode(date),{now,fetcher},extraLeagues));
  const dateResults=batches.flatMap(batch=>batch.dateResults),matchesFetched=batches.flatMap(batch=>batch.matches);
  const data={league,source:'ESPN',sources:batches.flatMap(batch=>batch.sources),retrievedAt:checkedAt,matches:matchesFetched,dateResults,calendars:Object.assign({},...batches.map(batch=>batch.calendars)),requestAttempts:batches.reduce((sum,batch)=>sum+batch.requestAttempts,0),responseBytes:batches.reduce((sum,batch)=>sum+batch.responseBytes,0),state:batches.some(batch=>batch.state==='partial')?'partial':matchesFetched.length?'collected':'empty',modelEnabled:false};
  for(const [season,calendar] of Object.entries(data.calendars))calendars[season]=calendar;
  for(const result of data.dateResults){
   const prior=coverage[result.date];
   if(acceptedDateStates.has(result.state)){
    const count=result.matches?.length||0;
    coverage[result.date]={state:result.state,checkedAt,recheckAt:result.state==='empty'?new Date(now+emptyRecheckMs).toISOString():null,matchCount:count,source:'ESPN',provenanceUrl:historicalScoreboardURL(league,dateCode(result.date),dateCode(result.date),extraLeagues)};
   }else{
    coverage[result.date]={state:result.state,checkedAt,retryAt:dateRetryAt(result,prior,now),consecutiveFailures:(prior?.consecutiveFailures||0)+1,error:result.error||'Historical source unavailable',source:'ESPN',provenanceUrl:historicalScoreboardURL(league,dateCode(result.date),dateCode(result.date),extraLeagues)};
   }
  }
  const cachedMatches=(old?.matches||[]).filter(match=>match.providerId&&validDay(match.date)&&Date.parse(match.date)>=now-lookbackDays*day).map(match=>match.provenance?match:{...match,provenance:{provider:'ESPN',url:historicalScoreboardURL(league,dateCode(match.date),dateCode(match.date),extraLeagues),recordId:String(match.providerId),retrievedAt:old?.retrievedAt||null}});
  const rows=new Map(cachedMatches.map(match=>[String(match.providerId),match]));
  let newMatches=0;
  for(const match of data.matches){
   const id=String(match.providerId),prior=rows.get(id);
   if(prior&&!sameHistoricalResult(prior,match))throw Error('Historical result conflict');
   if(!prior)newMatches++;
   rows.set(id,prior?{...prior,...match}:match);
  }
  const matches=[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-3000);
  const latestCollected=latestContiguousDate(coverage,old?.latestCollected,recentStart,yesterday);
  let nextBackfillDate=currentCursor;
  while(validDay(nextBackfillDate)&&Date.parse(nextBackfillDate)>=Date.parse(backfillStartDate)&&acceptedDateStates.has(coverage[nextBackfillDate]?.state))nextBackfillDate=addDays(nextBackfillDate,-1);
  const backfillDatesProcessed=Math.min(backfillDatesTotal,processedDates(coverage,backfillStartDate,backfillEndDate)+legacyBackfillDates),backfillDatesRemaining=Math.max(0,backfillDatesTotal-backfillDatesProcessed);
  const backfillComplete=backfillDatesRemaining===0;
  const successfulDates=data.dateResults.filter(result=>acceptedDateStates.has(result.state)).length;
  const failedDates=data.dateResults.filter(result=>!acceptedDateStates.has(result.state));
  const checkpoint={from:dates[0],to:dates[dates.length-1],dates:successfulDates,requests:data.requestAttempts,matches:data.matches.length,state:data.state,collectionType,checkedAt};
  const checkpoints=[...(old?.checkpoints||[]),checkpoint].slice(-100);
  const saved={...old,...data,matches,dateCoverage:coverage,calendars,legacyBackfillDates,latestCollected,nextBackfillDate,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:backfillDatesTotal?backfillDatesProcessed/backfillDatesTotal:1,backfillComplete,checkpoints};
  const estimatedKVBytes=new TextEncoder().encode(JSON.stringify(saved)).length;
  if(estimatedKVBytes>10*1024*1024)throw Error('Historical cache safety limit exceeded');
  await env.LIVE_CACHE.put(key,JSON.stringify(saved),{});
  if(newMatches)await recordHistoryRevision(env,league,'expanded',data.retrievedAt);
  const rate=collectionRate(coverage,now),emptyDateCount=Object.values(coverage).filter(item=>item.state==='empty').length,unavailableDateCount=Object.values(coverage).filter(item=>item.state==='unavailable').length;
  const failed=failedDates.length>0,failureReason=failed?failedDates.map(result=>result.error).filter(Boolean).join('; ').slice(0,220):null;
  const wallDurationMs=Math.max(0,Math.round(performance.now()-started));
  const status={league,source:'ESPN',state:failed?'degraded':backfillComplete?'scanned':'collecting',lastCollectionState:data.state,lastTargetDate:dates[dates.length-1],lastWindowStart:dates[0],lastCollectedCount:newMatches,processedRecords:newMatches,lastAttemptProcessedRecords:newMatches,matches:matches.length,checkedAt,lastCheck:checkedAt,lastSuccessfulCheck:successfulDates?checkedAt:priorStatus?.lastSuccessfulCheck||null,lastSuccessfulProcessing:successfulDates?checkedAt:priorStatus?.lastSuccessfulProcessing||old?.retrievedAt||null,latestCollected,nextBackfillDate,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:saved.backfillProgress,backfillComplete,dataCompleteness:emptyDateCount?'provisional-empty-responses':'incomplete',emptyDateCount,unavailableDateCount,lastWindow:checkpoint,checkpoints,consecutiveFailures:failed?(priorStatus?.consecutiveFailures||0)+1:0,failureReason,error:failureReason,retryAt:failed?failedDates.map(result=>coverage[result.date]?.retryAt).filter(Boolean).sort()[0]||null:null,recoveryState:priorStatus?.consecutiveFailures&&!failed?'recovered':failed?'retry-scheduled':null,nextScheduledAt,freshness:freshness(successfulDates?checkedAt:priorStatus?.lastSuccessfulProcessing||old?.retrievedAt,now,rotation.length*4*slotDuration/1000),seasonMatches:Object.fromEntries([...new Set(matches.map(match=>match.season).filter(Number.isInteger))].sort().map(season=>[season,matches.filter(match=>match.season===season).length])),requestBudget:budget,pendingUpcomingFixtures:priority.pendingFixtures,nextUpcomingDeadline:priority.nextDeadline,prioritySnapshotState:priority.prioritySource,requestsUsed:data.requestAttempts,maxConcurrentRequests,responseBytes:data.responseBytes,wallDurationMs,estimatedKVBytes,cpuTimeMs:null,cpuTimeSource:'Cloudflare invocation analytics; not exposed to Worker JavaScript',datesPerDay:rate.datesPerDay,rateSampleDays:rate.sampleDays,estimatedCompletionDays:rate.datesPerDay?backfillDatesRemaining/rate.datesPerDay:null,modelEnabled:false};
  await env.LIVE_CACHE.put(statusKey,JSON.stringify(status),{});
  return {state:failed?'degraded':'completed',league,source:'ESPN',processedCount:newMatches,matchCount:newMatches,datesProcessed:successfulDates,datesRemaining:backfillDatesRemaining,requestCount:data.requestAttempts,responseBytes:data.responseBytes,datesPerDay:rate.datesPerDay,estimatedCompletionDays:status.estimatedCompletionDays,lastSuccessfulProcessing:status.lastSuccessfulProcessing,wallDurationMs,nextScheduledAt:status.nextScheduledAt,failureReason};
 }catch(error){
  const failureReason=String(error?.message||error).slice(0,220),consecutiveFailures=(priorStatus?.consecutiveFailures||0)+1,retryAt=new Date(now+Math.min(24*3600000,15*60000*2**Math.min(consecutiveFailures-1,6))).toISOString();
  const backfillDatesProcessed=Math.min(backfillDatesTotal,processedDates(coverage,backfillStartDate,backfillEndDate)+legacyBackfillDates),backfillDatesRemaining=Math.max(0,backfillDatesTotal-backfillDatesProcessed);
  await env.LIVE_CACHE.put(statusKey,JSON.stringify({...priorStatus,league,source:'ESPN',state:'failed',matches:old?.matches?.length||0,processedRecords:0,lastAttemptProcessedRecords:0,checkedAt,lastCheck:checkedAt,lastSuccessfulProcessing:priorStatus?.lastSuccessfulProcessing||old?.retrievedAt||null,failureReason,error:failureReason,consecutiveFailures,retryAt,recoveryState:'retry-scheduled',nextScheduledAt:retryAt,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:backfillDatesTotal?backfillDatesProcessed/backfillDatesTotal:0,backfillComplete:backfillDatesRemaining===0,freshness:freshness(priorStatus?.lastSuccessfulProcessing||old?.retrievedAt,now,rotation.length*4*slotDuration/1000),requestBudget:budget,maxConcurrentRequests,modelEnabled:false}),{});
  return {state:'failed',failureReason,nextScheduledAt:retryAt};
 }
}
export async function expandedHistoryHealth(env,now=Date.now()){
 return Promise.all(expandedHistory.map(async league=>{
  const status=await env.LIVE_CACHE.get('expanded-history-status:'+league,'json');
  const data=await env.LIVE_CACHE.get('expanded-history:'+league,'json');
  const lastSuccessfulProcessing=status?.lastSuccessfulProcessing||data?.retrievedAt||null;
  const today=isoDay(now),backfillStartDate=status?.backfillStartDate||data?.backfillStartDate||addDays(today,-historyLookbackDays[league]),backfillEndDate=status?.backfillEndDate||data?.backfillEndDate||addDays(addDays(today,-1),-1),backfillDatesTotal=status?.backfillDatesTotal??data?.backfillDatesTotal??daysInclusive(backfillStartDate,backfillEndDate),cursor=status?.nextBackfillDate||data?.nextBackfillDate||backfillEndDate,processed=processedDates(data?.dateCoverage||{},backfillStartDate,backfillEndDate),backfillDatesProcessed=status?.backfillDatesProcessed??data?.backfillDatesProcessed??processed,backfillDatesRemaining=status?.backfillDatesRemaining??data?.backfillDatesRemaining??Math.max(0,backfillDatesTotal-backfillDatesProcessed),rate=collectionRate(data?.dateCoverage||{},now);
  return {...status,league,source:'ESPN',state:status?.state||'waiting',matches:status?.matches??data?.matches?.length??0,lastSuccessfulProcessing,lastCheck:status?.lastCheck||status?.checkedAt||null,latestCollected:status?.latestCollected||data?.latestCollected||null,nextBackfillDate:cursor,backfillStartDate,backfillEndDate,backfillDatesTotal,backfillDatesProcessed,backfillDatesRemaining,backfillProgress:status?.backfillProgress??data?.backfillProgress??(backfillDatesTotal?backfillDatesProcessed/backfillDatesTotal:1),backfillComplete:status?.backfillComplete??data?.backfillComplete??backfillDatesRemaining===0,lastWindow:status?.lastWindow||data?.checkpoints?.at(-1)||null,checkpoints:status?.checkpoints||data?.checkpoints||[],nextScheduledAt:status?.nextScheduledAt||nextLeagueSlot(league,now),freshness:freshness(lastSuccessfulProcessing,now,expandedHistory.length*4*slotDuration/1000),datesPerDay:status?.datesPerDay??rate.datesPerDay,estimatedCompletionDays:status?.estimatedCompletionDays??(rate.datesPerDay?backfillDatesRemaining/rate.datesPerDay:null),emptyDateCount:status?.emptyDateCount??Object.values(data?.dateCoverage||{}).filter(item=>item.state==='empty').length,dataCompleteness:status?.dataCompleteness||'not-certified-by-empty-responses',requestBudget:status?.requestBudget??requestBudgets[league],maxConcurrentRequests,modelEnabled:false};
 }));
}
