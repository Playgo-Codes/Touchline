export const taskIds=['fixtures','market','archive','live','learning','ledger'];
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
  let old,entry;
  try{
   old=await this.storage.get('agent:'+id);
   const result=await work();
   entry={state:result?.busy?'waiting':['offline','failed'].includes(result?.state)?'failed':result?.state==='degraded'?'degraded':result===undefined||result?.state==='checked'?'checked':'completed',startedAt,finishedAt:new Date(this.clock()).toISOString()};
   entry.activity=Object.fromEntries(['inserted','settled','forecastCount','qualifiedCount','processedCount','matchCount'].filter(k=>Number.isSafeInteger(result?.[k])&&result[k]>=0).map(k=>[k,result[k]]));
   if(result?.snapshotPublished===true)entry.activity.snapshotPublished=true;
   return result;
  }catch(error){
   entry={state:'failed',startedAt,finishedAt:new Date(this.clock()).toISOString(),error:String(error?.message||error).slice(0,160)};
   throw error;
  }finally{
   try{if(entry){entry.consecutiveFailures=entry.state==='failed'?(old?.consecutiveFailures||0)+1:entry.state==='completed'?0:old?.consecutiveFailures||0;entry.recoveryState=entry.state==='failed'?'retry-next-scheduled-cycle':entry.state==='completed'&&old?.consecutiveFailures?'recovered':entry.consecutiveFailures?'awaiting-success':null;entry.durationMs=Math.max(0,Date.parse(entry.finishedAt)-Date.parse(entry.startedAt));}if(entry)await this.storage.put('agent:'+id,{id,...entry,lastChecked:['checked','completed'].includes(entry.state)?entry.finishedAt:old?.lastChecked||null,lastSuccess:entry.state==='completed'?entry.finishedAt:old?.lastSuccess||null,lastSuccessfulCheck:['checked','completed'].includes(entry.state)?entry.finishedAt:old?.lastSuccessfulCheck||old?.lastChecked||null,lastActivity:entry.state==='completed'?entry.activity:old?.lastActivity||null,logs:[entry,...(old?.logs||[])].slice(0,10)});}finally{this.active.delete(id);}
  }
 }
 async status(){
  return Object.fromEntries(await Promise.all(taskIds.map(async id=>{const old=await this.storage.get('agent:'+id);return [id,this.active.has(id)?{...old,...this.active.get(id),finishedAt:null}:agentFreshness(old,this.clock())]})));
 }
}
