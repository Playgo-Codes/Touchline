import {corroborateSeason} from './openfootball-corroboration.mjs';
import {identityRegistryFor} from './openfootball-identities.mjs';
import {parseOpenFootballSeason} from './openfootball-season.mjs';
import {createOpenFootballIdentityResolver} from './openfootball-identity.mjs';
import {recordHistoryRevision} from './history-revision.mjs';

const collectionInterval=5*60*1000;
const sourceRetryBase=15*60*1000;
const completedRecheck=30*24*60*60*1000;
const maxSourceBytes=1000000;
const maxCachedMatches=3000;

export const openFootballImportSources=Object.freeze([
 {league:'UEFA Champions League',season:2025,source:'https://raw.githubusercontent.com/openfootball/champions-league/master/2025-26/cl.txt'},
 {league:'UEFA Champions League',season:2024,source:'https://raw.githubusercontent.com/openfootball/champions-league/master/2024-25/cl.txt'},
 {league:'UEFA Europa League',season:2024,source:'https://raw.githubusercontent.com/openfootball/champions-league/master/2024-25/el.txt'},
 {league:'UEFA Conference League',season:2024,source:'https://raw.githubusercontent.com/openfootball/champions-league/master/2024-25/conf.txt'}
]);

const sourceKey=({league,season})=>'openfootball-import:v1:'+league+':'+season;
const utcDate=now=>new Date(now).toISOString();
const sourceDateUrl=(source,date)=>'https://site.api.espn.com/apis/site/v2/sports/soccer/'+({'UEFA Champions League':'uefa.champions','UEFA Europa League':'uefa.europa','UEFA Conference League':'uefa.europa.conf'}[source.league])+'/scoreboard?dates='+date.replaceAll('-','')+'&limit=500';
const sameResult=(a,b)=>a.providerId===b.providerId&&a.date===b.date&&a.home===b.home&&a.away===b.away&&a.homeGoals===b.homeGoals&&a.awayGoals===b.awayGoals;

function retryAt(now,attempts,response){
 const header=response?.headers?.get('Retry-After');
 if(header){
  const seconds=Number(header),timestamp=Date.parse(header);
  const requested=Number.isFinite(seconds)?seconds*1000:Number.isFinite(timestamp)?timestamp-now:0;
  if(requested>0)return now+Math.min(24*60*60*1000,requested);
 }
 return now+Math.min(24*60*60*1000,sourceRetryBase*2**Math.min(Math.max(0,attempts-1),6));
}

async function saveHealth(storage,states,selected,now){
 const current=selected||states.find(({state})=>state&&state.status!=='complete'&&state.status!=='unavailable')||null;
 const terminal=states.length&&states.every(({state})=>state?.status==='complete'||state?.status==='unavailable');
 const overall=current?.state?.status||(terminal?(states.every(({state})=>state?.status==='complete')?'complete':states.every(({state})=>state?.status==='unavailable')?'unavailable':'partial'):'waiting');
 const jobs=Object.fromEntries(states.map(({source,state})=>[source.league+':'+source.season,{
  league:source.league,season:source.season,source:source.source,state:state?.status||'waiting',
  sourceMatches:state?.sourceMatches||0,datesTotal:state?.dates?.length||0,datesProcessed:state?.datesProcessed||0,
  datesRemaining:Math.max(0,(state?.dates?.length||0)-(state?.datesProcessed||0)),verifiedMatches:state?.verifiedMatches||0,
  importedMatches:state?.importedMatches||0,duplicates:state?.duplicates||0,quarantined:state?.quarantined||0,unverifiedDates:state?.unverifiedDates||0,
  excludedRecords:state?.excludedRecords?.length||0,unmappedIdentities:state?.unmappedIdentities||0,
  sourceHttpStatus:state?.sourceHttpStatus||null,providerHttpStatuses:state?.lastProviderHttpStatuses||[],
  lastCheck:state?.lastCheck||null,lastSuccessfulProcessing:state?.lastSuccessfulProcessing||null,
  nextScheduledAt:state?.nextAttemptAt?utcDate(state.nextAttemptAt):null,failureReason:state?.failureReason||null
 }]));
 await storage.put('openfootball-import-health',{state:overall,checkedAt:utcDate(now),activeSource:current?current.source.league+':'+current.source.season:null,jobs});
}

export async function syncOpenFootballImports(env,storage,now=Date.now(),fetcher=fetch){
 if(!env?.LIVE_CACHE||!storage?.get||!storage?.put)throw Error('Historical import storage unavailable');
 if(Math.floor(now/60000)%5===0)return {state:'skipped',source:'OpenFootball',skipReason:'ESPN historical collection slot reserved',datesProcessed:0,datesRemaining:0,requestCount:0,nextScheduledAt:utcDate(Math.floor(now/60000+1)*60000)};
 const states=await Promise.all(openFootballImportSources.map(async source=>({source,state:await storage.get(sourceKey(source))||null})));
 let selected=null,nextScheduledAt=null;
 for(const candidate of states){
  const state=candidate.state;
  if(state?.status==='complete'&&Number(state.nextAttemptAt)>now)continue;
  const due=Number(state?.nextAttemptAt)||0;
  if(due>now){
   nextScheduledAt=nextScheduledAt===null?due:Math.min(nextScheduledAt,due);
   if(['prepared','collecting'].includes(state?.status))break;
   continue;
  }
  selected=candidate;break;
 }
 if(!selected){
  const next=nextScheduledAt||now+completedRecheck;
  await saveHealth(storage,states,null,now);
  return {state:'skipped',skipReason:'No verified historical source is due',source:'OpenFootball',datesProcessed:0,datesRemaining:0,requestCount:0,nextScheduledAt:utcDate(next)};
 }

 const {source}=selected;
 const prior=selected.state||{status:'waiting',attempts:0,sourceMatches:0,datesProcessed:0,verifiedMatches:0,importedMatches:0,duplicates:0,quarantined:0};
 const registry=identityRegistryFor(source.league,source.season);
 if(!registry.length)return {state:'skipped',source:'OpenFootball',league:source.league,season:source.season,skipReason:'No verified team identity registry'};
 let state={...prior,source:source.source,league:source.league,season:source.season};
 if(state.status==='complete')state={...state,status:'waiting',body:undefined,nextOffset:0};

 if(typeof state.body!=='string'){
  const response=await fetcher(source.source,{signal:AbortSignal.timeout(6500),headers:{Accept:'text/plain','User-Agent':'Touchline/1.0'}});
  if(!response.ok){
   const failureReason='OpenFootball source HTTP '+response.status;
   const nextAttemptAt=response.status===404?now+completedRecheck:retryAt(now,(state.attempts||0)+1,response);
   state={...state,status:response.status===404?'unavailable':'failed',attempts:(state.attempts||0)+1,failureReason,sourceHttpStatus:response.status,lastCheck:utcDate(now),nextAttemptAt};
   await storage.put(sourceKey(source),state);
   selected.state=state;
   await saveHealth(storage,states,selected,now);
   return {state:'degraded',source:'OpenFootball',league:source.league,season:source.season,failureReason,nextScheduledAt:utcDate(state.nextAttemptAt),requestCount:1};
  }
  const body=await response.text();
  if(new TextEncoder().encode(body).length>maxSourceBytes)throw Error('OpenFootball season source exceeds size limit');
  const parsed=parseOpenFootballSeason(body,{league:source.league,season:source.season,source:source.source,resolveTeam:createOpenFootballIdentityResolver(source.league,registry),now});
  if(!parsed.accepted.length)throw Error('OpenFootball source contains no identity-verified results');
  const dates=[...new Set(parsed.accepted.map(row=>row.date))].sort();
  state={...state,status:'prepared',body,dates,sourceMatches:parsed.accepted.length,excludedRecords:parsed.excluded,
   unmappedIdentities:parsed.excluded.filter(row=>row.reason==='unverified-team').length,nextOffset:0,datesProcessed:0,
   verifiedMatches:0,importedMatches:0,duplicates:0,quarantined:0,unverifiedDates:0,quarantine:[],attempts:0,
   sourceHttpStatus:response.status,preparedAt:utcDate(now),lastCheck:utcDate(now),nextAttemptAt:now+collectionInterval,failureReason:null};
  await storage.put(sourceKey(source),state);
  selected.state=state;
  await saveHealth(storage,states,selected,now);
  return {state:'completed',source:'OpenFootball',league:source.league,season:source.season,processedCount:parsed.accepted.length,sourceMatches:parsed.accepted.length,importedMatches:0,excludedRecords:parsed.excluded.length,datesProcessed:0,datesRemaining:dates.length,requestCount:1,sourceHttpStatus:state.sourceHttpStatus,lastSuccessfulProcessing:state.lastCheck,nextScheduledAt:utcDate(state.nextAttemptAt)};
 }

 const date=state.dates?.[state.nextOffset||0];
 if(!date){
  state={...state,status:'complete',body:undefined,completedAt:utcDate(now),lastCheck:utcDate(now),nextAttemptAt:now+completedRecheck,failureReason:null};
  await storage.put(sourceKey(source),state);
  selected.state=state;
  await saveHealth(storage,states,selected,now);
  return {state:'completed',source:'OpenFootball',league:source.league,season:source.season,processedCount:0,datesProcessed:0,datesRemaining:0,requestCount:0,lastSuccessfulProcessing:state.lastSuccessfulProcessing,nextScheduledAt:utcDate(state.nextAttemptAt)};
 }

 const result=await corroborateSeason({league:source.league,season:source.season,source:source.source,registry,body:state.body,now,fetcher,offset:state.nextOffset||0,limit:1});
 const evidence=result.dateEvidence[0];
 if(!evidence)throw Error('Historical source date checkpoint missing');
 if(['failed','unavailable','rate-limited'].includes(evidence.providerState)){
  const failureReason='ESPN corroboration '+evidence.providerState+(evidence.failureReason?': '+evidence.failureReason:'');
  state={...state,status:'retrying',attempts:(state.attempts||0)+1,failureReason,lastCheck:utcDate(now),lastProviderHttpStatuses:evidence.providerHttpStatuses,nextAttemptAt:retryAt(now,(state.attempts||0)+1,{headers:{get:()=>null}})};
  if(evidence.providerState==='rate-limited'&&Number.isFinite(evidence.retryAfterMs))state.nextAttemptAt=now+Math.max(30000,evidence.retryAfterMs);
  await storage.put(sourceKey(source),state);
  selected.state=state;
  await saveHealth(storage,states,selected,now);
  return {state:'degraded',source:'OpenFootball + ESPN',league:source.league,season:source.season,failureReason,datesProcessed:0,datesRemaining:state.dates.length-(state.nextOffset||0),requestCount:evidence.providerRequests||1,nextScheduledAt:utcDate(state.nextAttemptAt)};
 }

 if(evidence.providerState==='empty'&&(state.emptyRetries||0)<3){
  state={...state,status:'retrying',emptyRetries:(state.emptyRetries||0)+1,failureReason:'Expected historical events absent; provisional empty response',lastCheck:utcDate(now),lastProviderHttpStatuses:evidence.providerHttpStatuses,nextAttemptAt:retryAt(now,(state.emptyRetries||0)+1)};
  await storage.put(sourceKey(source),state);
  selected.state=state;
  await saveHealth(storage,states,selected,now);
  return {state:'degraded',source:'OpenFootball + ESPN',league:source.league,season:source.season,failureReason:state.failureReason,datesProcessed:0,datesRemaining:state.dates.length-(state.nextOffset||0),requestCount:evidence.providerRequests||1,nextScheduledAt:utcDate(state.nextAttemptAt)};
 }
 const cached=await env.LIVE_CACHE.get('expanded-history:'+source.league,'json');
 const old=cached&&Array.isArray(cached.matches)?cached:{league:source.league,source:'ESPN',matches:[],dateCoverage:{}};
 const matches=[...old.matches],byId=new Map(matches.filter(row=>row.providerId).map(row=>[String(row.providerId),row]));
 const quarantine=[...(state.quarantine||[])];
 const importedRows=[];
 let imported=0,duplicates=0,conflicts=0;
 for(const row of result.verified){
  const id=String(row.providerId||'');
  if(!/^\d{1,20}$/.test(id)){
   quarantine.push({date,recordId:row.sourceProvenance?.recordId||null,reason:'invalid-provider-event-id'});
   conflicts++;continue;
  }
  const existing=byId.get(id);
  if(existing){
   if(sameResult(existing,row))duplicates++;
   else{quarantine.push({date,recordId:row.sourceProvenance?.recordId||id,reason:'conflicting-cached-result'});conflicts++;}
   continue;
  }
  if(matches.length>=maxCachedMatches){
   quarantine.push({date,recordId:row.sourceProvenance?.recordId||id,reason:'historical-cache-capacity'});
   conflicts++;continue;
  }
  const importedRow={...row,sourceProvenance:{...row.sourceProvenance,provider:'OpenFootball',league:source.league,season:source.season,retrievedAt:state.preparedAt},corroboration:{provider:'ESPN',url:sourceDateUrl(source,date),recordId:id,retrievedAt:utcDate(now)}};
  matches.push(importedRow);importedRows.push(importedRow);byId.set(id,importedRow);imported++;
 }
 for(const row of result.unverified)quarantine.push({date,recordId:row.recordId||null,reason:row.rejectionReason||'no-matching-provider-event'});
 const nextOffset=result.nextOffset;
 const completed=nextOffset>=result.datesTotal;
 const nextAttemptAt=completed?now+completedRecheck:now+collectionInterval;
 let updated={...old,matches:matches.sort((a,b)=>a.date.localeCompare(b.date)),openFootballImportedAt:imported?utcDate(now):old.openFootballImportedAt};
 if(imported&&new TextEncoder().encode(JSON.stringify(updated)).length>10*1024*1024){
  for(const row of importedRows)quarantine.push({date,recordId:row.sourceProvenance?.recordId||null,reason:'historical-cache-byte-limit'});
  conflicts+=importedRows.length;imported=0;
  updated=old;
 }
 if(imported)await env.LIVE_CACHE.put('expanded-history:'+source.league,JSON.stringify(updated),{});
 state={...state,status:completed?'complete':'collecting',body:completed?undefined:state.body,nextOffset,datesProcessed:(state.datesProcessed||0)+1,
  verifiedMatches:(state.verifiedMatches||0)+result.verified.length,importedMatches:(state.importedMatches||0)+imported,
  duplicates:(state.duplicates||0)+duplicates,quarantined:(state.quarantined||0)+result.unverified.length+conflicts,
  unverifiedDates:(state.unverifiedDates||0)+(evidence.providerState==='empty'?1:0),
  quarantine:quarantine.slice(-500),lastCheck:utcDate(now),lastSuccessfulProcessing:utcDate(now),lastDate:date,lastProviderHttpStatuses:evidence.providerHttpStatuses,
  attempts:0,emptyRetries:0,failureReason:null,nextAttemptAt,completedAt:completed?utcDate(now):null,pendingHistoryRevision:imported>0||state.pendingHistoryRevision===true};
 await storage.put(sourceKey(source),state);
 if(state.pendingHistoryRevision){
  await recordHistoryRevision(env,source.league,'expanded',utcDate(now));
  state={...state,pendingHistoryRevision:false};
  await storage.put(sourceKey(source),state);
 }
 selected.state=state;
 await saveHealth(storage,states,selected,now);
 return {state:'completed',source:'OpenFootball + ESPN',league:source.league,season:source.season,processedCount:imported,matchCount:imported,importedMatches:imported,matchesChecked:evidence.sourceRows,verifiedMatches:result.verified.length,datesProcessed:1,datesRemaining:Math.max(0,result.datesTotal-nextOffset),quarantined:result.unverified.length+conflicts,unverifiedDates:evidence.providerState==='empty'?1:0,duplicates,requestCount:evidence.providerRequests||1,sourceHttpStatus:state.sourceHttpStatus,providerHttpStatus:evidence.providerHttpStatuses.at(-1)||null,lastSuccessfulProcessing:state.lastSuccessfulProcessing,nextScheduledAt:utcDate(state.nextAttemptAt)};
}
