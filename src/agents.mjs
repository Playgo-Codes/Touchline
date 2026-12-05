export const taskIds=['fixtures','market','archive','live','learning','ledger','research','players','lineup','calibration','audit','rank','news','breaking','rumors','injury','verify'];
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
   // Exponential backoff: a hard-failed agent is skipped until its retryAt so a
   // down provider is not hammered every tick. The first retry is immediate
   // (delay 0); backoff escalates from the second consecutive hard failure and
   // resets to zero on success. Degraded runs still did useful work, so they do
   // not escalate the backoff.
   const retryAtMs=Date.parse(old?.retryAt);
   if(Number.isFinite(retryAtMs)&&retryAtMs>this.clock()){
    backoffSkipped=true;
    entry={state:'skipped',startedAt,finishedAt:new Date(this.clock()).toISOString(),skipReason:`Backoff: retry at ${old.retryAt}`,failureReason:old?.failureReason||null};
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
   try{if(entry){const failed=['failed','degraded'].includes(entry.state),hardFailed=entry.state==='failed';entry.consecutiveFailures=failed?(old?.consecutiveFailures||0)+1:entry.state==='completed'?0:old?.consecutiveFailures||0;const BACKOFF_BASE=120000,BACKOFF_CAP=900000,BACKOFF_MAX_FAILURES=8;if(hardFailed){const delay=entry.consecutiveFailures<2?0:Math.min(BACKOFF_CAP,BACKOFF_BASE*2**Math.max(0,entry.consecutiveFailures-2));entry.retryAt=new Date(Date.parse(entry.finishedAt)+delay).toISOString();entry.recoveryState=entry.consecutiveFailures>=BACKOFF_MAX_FAILURES?'circuit-open':entry.consecutiveFailures>=2?'backoff-scheduled':'retry-next-scheduled-cycle';}else if(entry.state==='completed'){entry.retryAt=null;entry.recoveryState=old?.consecutiveFailures?'recovered':null;}else if(entry.state==='degraded'){entry.retryAt=old?.retryAt||null;entry.recoveryState='retry-next-scheduled-cycle';}else{entry.retryAt=old?.retryAt||null;entry.recoveryState=backoffSkipped?'backoff':(entry.consecutiveFailures?'awaiting-success':null);}entry.durationMs=Math.max(0,Date.parse(entry.finishedAt)-Date.parse(entry.startedAt));const scheduled=Date.parse(result?.nextScheduledAt);entry.nextScheduledAt=Number.isFinite(scheduled)&&scheduled>Date.parse(entry.finishedAt)?new Date(scheduled).toISOString():(entry.retryAt&&Date.parse(entry.retryAt)>Date.parse(entry.finishedAt)?entry.retryAt:new Date(Date.parse(entry.finishedAt)+60000).toISOString());}      if(entry)await this.storage.put('agent:'+id,{id,...entry,dataSource:entry.activity?.source??old?.lastActivity?.source??null,healthState:['failed','stale','degraded'].includes(entry.state)?'degraded':entry.state==='completed'?'healthy':'waiting',lastChecked:entry.state==='waiting'?old?.lastChecked||null:entry.finishedAt,lastSuccess:entry.state==='completed'?entry.finishedAt:old?.lastSuccess||null,lastSuccessfulProcessing:result?.lastSuccessfulProcessing|| (entry.state==='completed'?entry.finishedAt:old?.lastSuccessfulProcessing||null),lastSuccessfulCheck:['checked','completed','skipped','degraded'].includes(entry.state)?entry.finishedAt:old?.lastSuccessfulCheck||old?.lastChecked||null,lastActivity:['completed','degraded'].includes(entry.state)?entry.activity:old?.lastActivity||null,logs:[entry,...(old?.logs||[])].slice(0,10)});}finally{this.active.delete(id);}
  }
 }
 async status(){
  return Object.fromEntries(await Promise.all(taskIds.map(async id=>{const old=await this.storage.get('agent:'+id);return [id,this.active.has(id)?{...old,...this.active.get(id),finishedAt:null}:agentFreshness(old,this.clock())]})));
 }
}
