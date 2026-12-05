import {feedLeagues,parseLive} from './live.mjs';
export async function recoverResults(ledger,now=Date.now(),fetcher=fetch){
 const pending=ledger.recoveryCandidates(now);
 let checked=0,settled=0,verified=0,errors=0,postponed=0,cancelled=0,unsupported=0,deferred=0,quarantined=0;
 const requests=new Map();
 for(const p of pending){
  const leagueId=feedLeagues.find(([name])=>name===p.league)?.[1];
  if(!leagueId){unsupported++;ledger.noteRecovery(p.id,now,'unsupported provider',{countAttempt:false});continue;}
  try{
   // Query a 3-day window around the original kickoff so rescheduled matches on adjacent dates are still recovered.
   const base=new Date(p.kickoff);
   const dayStr=o=>new Date(base.getTime()+o*86400000).toISOString().slice(0,10).replaceAll('-','');
   const range=dayStr(-1)+'-'+dayStr(1);
   const key=leagueId+'/'+range;
   if(!requests.has(key)&&requests.size>=3){deferred++;ledger.noteRecovery(p.id,now,'deferred:request-budget',{countAttempt:false});continue;}
   checked++;
   if(!requests.has(key))requests.set(key,(async()=>{
   const r=await fetcher('https://site.api.espn.com/apis/site/v2/sports/soccer/'+leagueId+'/scoreboard?dates='+range+'&limit=200',{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
   if(!r.ok){
    const error=Error('HTTP '+r.status);error.status=r.status;
    const retryAfter=r.headers?.get('Retry-After');
    const numeric=Number(retryAfter);
    error.retryAfterMs=retryAfter?(Number.isFinite(numeric)?numeric*1000:Math.max(0,Date.parse(retryAfter)-now)):0;
    throw error;
   }
   return await r.json();
   })());
   const games=parseLive(await requests.get(key),p.league).filter(m=>m.providerId===p.providerId);
   const count=ledger.reconcile(games,now);
   settled+=count;
   const byId=games.find(m=>m.providerId===p.providerId);
   const quarantinedMatch=typeof ledger.evidenceQuarantined==='function'&&ledger.evidenceQuarantined(p.id);
   const note=quarantinedMatch?'quarantined:evidence-conflict':!byId?(p.recoveryState||'not found'):(byId.home!==p.home||byId.away!==p.away)?'quarantined:identity-mismatch':byId.kickoff!==p.kickoff?'rescheduled':byId.status==='finished'?(count?'settled-verified':byId.regulationFinal?'settlement rejected':'non-regulation final'):byId.status;
   if(byId?.status==='postponed')postponed++;
   if(byId?.status==='cancelled')cancelled++;
   if(note.startsWith('quarantined:'))quarantined++;
   if(note==='settled-verified')verified++;
   ledger.noteRecovery(p.id,now,note,{countAttempt:note==='not found'||note==='settlement rejected'||note==='non-regulation final',...(note==='settled-verified'?{verified:true}:{})});
  }catch(error){
   errors++;
   const reason=String(error?.message||error).slice(0,120),message='provider error: '+reason;
   const state=['postponed','rescheduled','suspended'].includes(p.recoveryState)?p.recoveryState:message;
   ledger.noteRecovery(p.id,now,state,{status:Number(error?.status)||0,retryAfterMs:Number(error?.retryAfterMs)||0,error:message});
   console.warn('Result recovery failed for',p.id,message);
  }
 }
 return {checked,settled,verified,errors,postponed,cancelled,unsupported,deferred,quarantined,providerRequests:requests.size};
}
