export const taskIds=['fixtures','market','archive','live','learning'];
export async function runAgent(env,id,work,clock=Date.now){
 const key='agent-v1:'+id;
 const old=await env.LIVE_CACHE.get(key,'json');
 const startedAt=new Date(clock()).toISOString();
 const running={id,state:'running',startedAt,lastSuccess:old?.lastSuccess||null,logs:old?.logs||[]};
 await env.LIVE_CACHE.put(key,JSON.stringify(running),{expirationTtl:86400});
 try{
  const result=await work();
  const finishedAt=new Date(clock()).toISOString();
  const state=result?.busy?'waiting':'completed';
  const entry={state,startedAt,finishedAt};
  await env.LIVE_CACHE.put(key,JSON.stringify({...running,...entry,lastSuccess:state==='completed'?finishedAt:running.lastSuccess,logs:[entry,...running.logs].slice(0,10)}),{expirationTtl:86400});
  return result;
 }catch(error){
  const entry={state:'failed',startedAt,finishedAt:new Date(clock()).toISOString(),error:String(error?.message||error).slice(0,160)};
  await env.LIVE_CACHE.put(key,JSON.stringify({...running,...entry,logs:[entry,...running.logs].slice(0,10)}),{expirationTtl:86400});
  throw error;
 }
}
export function agentFreshness(record,now=Date.now()){
 if(!record)return {state:'waiting',logs:[]};
 const stamp=Date.parse(record.finishedAt||record.startedAt);
 if(!Number.isFinite(stamp)||now-stamp>180000)return {...record,state:'stale'};
 return record;
}
export async function agentStatus(env,now=Date.now()){
 const entries=await Promise.all(taskIds.map(async id=>[id,agentFreshness(await env.LIVE_CACHE.get('agent-v1:'+id,'json'),now)]));
 return Object.fromEntries(entries);
}
