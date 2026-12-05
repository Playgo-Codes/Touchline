import {corroborateFixture} from './fixture-corroboration.mjs';
const key='secondary-fixtures-v2';
const leagues={PL:'Premier League',PD:'La Liga',BL1:'Bundesliga',SA:'Serie A',FL1:'Ligue 1',DED:'Eredivisie',PPL:'Primeira Liga',CL:'UEFA Champions League',ELC:'EFL Championship',WC:'FIFA World Cup'};
export async function secondaryFixtures(env,now=Date.now(),fetcher=fetch){
 const report=async(state,details={})=>{await env.LIVE_CACHE.put('secondary-fixtures-status',JSON.stringify({state,checkedAt:new Date(now).toISOString(),...details}),{expirationTtl:86400}).catch(()=>{});};
 const status=await env.LIVE_CACHE.get('secondary-fixtures-status','json').catch(()=>null);
 if(!env.FOOTBALL_DATA_TOKEN){if(status?.state!=='unconfigured'||now-Date.parse(status.checkedAt)>=21600000)await report('unconfigured');return null;}
 if(status&&status.state!=='ready'&&now-Date.parse(status.checkedAt)<1800000)return null;
 const cached=await env.LIVE_CACHE.get(key,'json').catch(()=>null);
 const age=now-Date.parse(cached?.retrievedAt);
 if(Number.isFinite(age)&&age>=0&&age<1800000)return cached;
 try{
 const from=new Date(now).toISOString().slice(0,10);
 const r=await fetcher('https://api.football-data.org/v4/matches',{headers:{'X-Auth-Token':env.FOOTBALL_DATA_TOKEN,Accept:'application/json'},signal:AbortSignal.timeout(5000)});
 if(!r.ok){await report('http-error',{httpStatus:r.status});return null;}
 const data=await r.json();if(!Array.isArray(data.matches)){await report('invalid-response');return null;}
 const games=data.matches.filter(m=>Object.hasOwn(leagues,m.competition?.code)&&typeof m.homeTeam?.name==='string'&&typeof m.awayTeam?.name==='string'&&Number.isFinite(Date.parse(m.utcDate))).map(m=>({league:leagues[m.competition.code],home:m.homeTeam.name,away:m.awayTeam.name,kickoff:m.utcDate,status:['TIMED','SCHEDULED'].includes(m.status)?'upcoming':'unknown'}));
 const kickoffDates=games.map(m=>String(m.kickoff).slice(0,10)).filter(Boolean).sort();
 const snapshot={source:'football-data.org',retrievedAt:new Date(now).toISOString(),coverageDate:from,coverageStartDate:kickoffDates[0]||from,coverageEndDate:kickoffDates[kickoffDates.length-1]||from,games};
 await env.LIVE_CACHE.put(key,JSON.stringify(snapshot),{expirationTtl:7200});await report('ready',{matchCount:games.length,receivedCount:data.matches.length});return snapshot;
 }catch(error){await report('request-failed',{errorType:error?.name==='TimeoutError'?'timeout':'request-or-storage-error'});return null;}
}
export function annotateFixtures(matches,secondary,now=Date.now()){
 return matches.map(m=>{
 if(m.status!=='upcoming')return m;
 const fixtureCorroboration=!Object.values(leagues).includes(m.league)?{state:'unavailable',reason:'competition-not-covered',independent:false}:secondary&&secondary.coverageStartDate&&secondary.coverageEndDate&&(String(m.kickoff).slice(0,10)<secondary.coverageStartDate||String(m.kickoff).slice(0,10)>secondary.coverageEndDate)?{state:'unavailable',reason:'date-not-covered',independent:false}:corroborateFixture(m,secondary,{now});
 return fixtureCorroboration.state==='conflict'?{...m,fixtureCorroboration,analysisPending:true,predictionReason:'Fixture sources disagree; forecast withheld',verification:{...m.verification,passed:false}}:{...m,fixtureCorroboration};
 });
}

// Evidence only: never substitute secondary IDs for primary ledger IDs.
export function secondaryFinalEvidence(match,rows,now=Date.now()){
 const kickoff=Date.parse(match?.kickoff);
 if(!Number.isFinite(kickoff)||kickoff>=now||!match?.home||!match?.away||match.home===match.away)return {state:'unavailable'};
 const candidates=(Array.isArray(rows)?rows:[]).filter(m=>m&&leagues[m.competition?.code]===match.league&&m.homeTeam?.name===match.home&&m.awayTeam?.name===match.away&&Date.parse(m.utcDate)===kickoff);
 if(candidates.length!==1)return {state:candidates.length?'ambiguous':'not-found'};
 const m=candidates[0],score=[m.score?.fullTime?.home,m.score?.fullTime?.away];
 if(!Number.isSafeInteger(m.id)||m.id<=0||m.status!=='FINISHED'||m.score?.duration!=='REGULAR'||!score.every(n=>Number.isInteger(n)&&n>=0))return {state:'unavailable'};
 return {state:'candidate',source:'football-data.org',secondaryId:String(m.id),league:match.league,home:match.home,away:match.away,kickoff:new Date(kickoff).toISOString(),score,regulationFinal:true};
}

// One bounded date query; callers must share the request budget across a cycle.
export async function fetchSecondaryFinalRows(env,day,fetcher=fetch){
 if(!env?.FOOTBALL_DATA_TOKEN)return {state:'unconfigured',rows:[]};
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)return {state:'invalid-date',rows:[]};
 try{
 const response=await fetcher('https://api.football-data.org/v4/matches?dateFrom='+day+'&dateTo='+day,{headers:{'X-Auth-Token':env.FOOTBALL_DATA_TOKEN,Accept:'application/json'},signal:AbortSignal.timeout(5000)});
 if(!response.ok)return {state:'http-error',httpStatus:response.status,rows:[]};
 const data=await response.json();
 if(!Array.isArray(data?.matches))return {state:'invalid-response',rows:[]};
 return {state:'ready',rows:data.matches};
 }catch{return {state:'request-failed',rows:[]};}
}

// Per-cycle request coalescing. No settlement authority is granted by this lookup.
export function createSecondaryResultLookup(env,fetcher=fetch,{maxRequests=2}={}){
 const requests=new Map();
 const budget=Number.isInteger(maxRequests)?Math.max(0,Math.min(3,maxRequests)):2;
 return {get requestCount(){return requests.size;},async lookup(match,now=Date.now()){
 if(!env?.FOOTBALL_DATA_TOKEN)return {state:'unconfigured'};
 if(!Object.values(leagues).includes(match?.league))return {state:'unsupported'};
 const kickoff=Date.parse(match?.kickoff);
 if(!Number.isFinite(kickoff)||kickoff>=now)return {state:'unavailable'};
 const day=new Date(kickoff).toISOString().slice(0,10);
 if(!requests.has(day)){
 if(requests.size>=budget)return {state:'deferred'};
 requests.set(day,fetchSecondaryFinalRows(env,day,fetcher));
 }
 const result=await requests.get(day);
 return result.state==='ready'?secondaryFinalEvidence(match,result.rows,now):{state:result.state,...(result.httpStatus?{httpStatus:result.httpStatus}:{})};
 }};
}
