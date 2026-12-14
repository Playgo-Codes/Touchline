export const taskIds=['fixtures','market','archive','live','learning','ledger','research','players','lineup','calibration','audit','rank','news','breaking','rumors','discovery','dynamic-history'];
export function agentFreshness(record,now=Date.now()){
 if(!record)return {state:'waiting',logs:[]};
 const stamp=Date.parse(record.finishedAt||record.startedAt);
 if(!Number.isFinite(stamp)||now-stamp>180000)return {...record,state:'stale'};
 return record;
}
export class AgentRegistry {
 constructor(storage,clock=Date.now){this.storage=storage;this.clock=clock;this.active=new Map();}
 async run(id,work){
  if(this.active.has(id))return {busy:true};
  const startedAt=new Date(this.clock()).toISOString();
  this.active.set(id,{id,state:'running',startedAt});
  let old,entry,result,backoffSkipped=false;
  try{
   old=await this.storage.get('agent:'+id);
   if(Date.parse(old?.retryAt)>this.clock()){
    backoffSkipped=true;
    entry={state:'skipped',startedAt,finishedAt:new Date(this.clock()).toISOString(),skipReason:'Provider backoff',failureReason:old.failureReason};
    return {state:'skipped',skipReason:entry.skipReason};
   }
   result=await work();
   const resultState=result?.state;
   const processed=resultState==='completed'||Number.isSafeInteger(result?.processedCount)||result?.snapshotPublished===true;
   entry={state:result?.busy?'waiting':['offline','failed'].includes(resultState)?'failed':resultState==='degraded'?'degraded':['waiting','cached','skipped'].includes(resultState)?'skipped':processed?'completed':'checked',startedAt,finishedAt:new Date(this.clock()).toISOString()};
   entry.failureReason=['failed','degraded'].includes(entry.state)?String(result?.failureReason||result?.error||resultState).slice(0,160):null;
   entry.activity=Object.fromEntries(['inserted','settled','forecastCount','qualifiedCount','processedCount','matchCount','matchesChecked','verifiedMatches','importedMatches','playersWithStatistics','lineupTeams','datesProcessed','datesRemaining','unverifiedDates','requestCount','responseBytes','duplicates','quarantined','excludedRecords','sourceMatches','sourceHttpStatus','providerHttpStatus','datesPerDay','estimatedCompletionDays','leaguesAwaitingEvidence'].filter(k=>Number.isFinite(result?.[k])&&result[k]>=0).map(k=>[k,result[k]]));
   if(typeof result?.league==='string')entry.activity.league=result.league;
   if(typeof result?.source==='string')entry.activity.source=result.source;
   if(Number.isInteger(result?.season))entry.activity.season=result.season;
   if(typeof result?.eventId==='string')entry.activity.eventId=result.eventId;
   if(result?.snapshotPublished===true)entry.activity.snapshotPublished=true;
   entry.processedRecords=Number.isSafeInteger(result?.processedCount)?result.processedCount:null;
   entry.nextScheduledAt=typeof result?.nextScheduledAt==='string'?result.nextScheduledAt:null;
   entry.skipReason=entry.state==='skipped'?String(result?.skipReason||result?.reason||resultState||'Not due').slice(0,160):null;
   return result;
  }catch(error){
   entry={state:'failed',startedAt,finishedAt:new Date(this.clock()).toISOString(),error:String(error?.message||error).slice(0,160)};
   entry.failureReason=entry.error;
   throw error;
  }finally{
   try{if(entry){const failed=['failed','degraded'].includes(entry.state);entry.consecutiveFailures=failed?(old?.consecutiveFailures||0)+1:entry.state==='completed'?0:old?.consecutiveFailures||0;entry.recoveryState=failed?'retry-next-scheduled-cycle':entry.state==='completed'&&old?.consecutiveFailures?'recovered':entry.consecutiveFailures?'awaiting-success':null;entry.hardFailures=entry.state==='failed'?(old?.hardFailures||0)+1:entry.state==='completed'?0:old?.hardFailures||0;
entry.retryAt=entry.state==='completed'?null:old?.retryAt||null;
if(entry.state==='failed'){
 const delay=entry.hardFailures<2?0:Math.min(900000,120000*2**Math.min(10,entry.hardFailures-2));
 entry.retryAt=new Date(Date.parse(entry.finishedAt)+delay).toISOString();
 entry.recoveryState=entry.hardFailures>=8?'circuit-open':delay?'backoff-scheduled':'retry-next-scheduled-cycle';
}
if(backoffSkipped)entry.recoveryState='backoff';
entry.recoveryMemory=updateRecoveryMemory(old?.recoveryMemory,entry);entry.durationMs=Math.max(0,Date.parse(entry.finishedAt)-Date.parse(entry.startedAt));const scheduled=Date.parse(result?.nextScheduledAt);entry.nextScheduledAt=new Date(Math.max(Number.isFinite(scheduled)&&scheduled>Date.parse(entry.finishedAt)?scheduled:Date.parse(entry.finishedAt)+60000,Date.parse(entry.retryAt)||0)).toISOString();}      if(entry)await this.storage.put('agent:'+id,{id,...entry,dataSource:entry.activity?.source??old?.lastActivity?.source??null,healthState:backoffSkipped||['failed','stale','degraded'].includes(entry.state)?'degraded':entry.state==='completed'?'healthy':'waiting',lastChecked:entry.state==='waiting'?old?.lastChecked||null:entry.finishedAt,lastSuccess:entry.state==='completed'?entry.finishedAt:old?.lastSuccess||null,lastSuccessfulProcessing:result?.lastSuccessfulProcessing|| (entry.state==='completed'?entry.finishedAt:old?.lastSuccessfulProcessing||null),lastSuccessfulCheck:!backoffSkipped&&['checked','completed','skipped','degraded'].includes(entry.state)?entry.finishedAt:old?.lastSuccessfulCheck||old?.lastChecked||null,lastActivity:['completed','degraded'].includes(entry.state)?entry.activity:old?.lastActivity||null,logs:[entry,...(old?.logs||[])].slice(0,10)});}finally{this.active.delete(id);}
  }
 }
 async status(){
  return Object.fromEntries(await Promise.all(taskIds.map(async id=>{const old=await this.storage.get('agent:'+id);return [id,this.active.has(id)?{...old,...this.active.get(id),finishedAt:null}:agentFreshness(old,this.clock())]})));
 }
}

export function updateRecoveryMemory(previous,entry){
 const old=previous||{};
 const failed=['failed','degraded'].includes(entry.state);
 const completed=entry.state==='completed';
 const reason=String(entry.failureReason||'').toLowerCase();
 const category=/429|rate.limit/.test(reason)?'rate-limit':/401|403|unauthorized|forbidden/.test(reason)?'authorization':/timeout|timed.out|network|fetch failed|5[0-9]{2}/.test(reason)?'transient-provider':/insufficient|unsupported|missing/.test(reason)?'evidence-gap':'unknown';
 const counts={...(old.failureCounts||{})};
 if(failed)counts[category]=(counts[category]||0)+1;
 const incident=failed?{category,firstSeen:old.incident?.category===category?old.incident.firstSeen:entry.finishedAt,lastSeen:entry.finishedAt,attempts:old.incident?.category===category?(old.incident.attempts||0)+1:1}:completed?null:old.incident||null;
 return {failureCounts:counts,incident,recoveredIncidents:(old.recoveredIncidents||0)+(completed&&old.incident?1:0),lastRecoveredAt:completed&&old.incident?entry.finishedAt:old.lastRecoveredAt||null,suggestedAction:incident?({ 'rate-limit':'respect-provider-backoff',authorization:'check-provider-credentials','transient-provider':'retry-bounded-or-fallback','evidence-gap':'seek-alternate-evidence',unknown:'inspect-failure'})[incident.category]:null};
}
