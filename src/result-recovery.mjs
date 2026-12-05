import {feedLeagues,parseLive} from './live.mjs';
export async function recoverResults(ledger,now=Date.now(),fetcher=fetch){
 const pending=ledger.recoveryCandidates(now);
 let checked=0,settled=0,errors=0,postponed=0,cancelled=0,unsupported=0,deferred=0,conflicts=0;
 const requests=new Map();
 for(const p of pending){
  const leagueId=feedLeagues.find(([name])=>name===p.league)?.[1];
  if(!leagueId){unsupported++;ledger.noteRecovery(p.id,now,'unsupported provider');continue;}
  try{
   // Query a 3-day window around the original kickoff so rescheduled matches on adjacent dates are still recovered.
   const base=new Date(p.kickoff);
   const dayStr=o=>new Date(base.getTime()+o*86400000).toISOString().slice(0,10).replaceAll('-','');
   const range=dayStr(-1)+'-'+dayStr(1);
   const key=leagueId+'/'+range;
   if(!requests.has(key)&&requests.size>=3){deferred++;continue;}
   checked++;
   if(!requests.has(key))requests.set(key,(async()=>{
   const r=await fetcher('https://site.api.espn.com/apis/site/v2/sports/soccer/'+leagueId+'/scoreboard?dates='+range+'&limit=200',{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
   if(!r.ok)throw Error('HTTP '+r.status);
   return await r.json();
   })());
   const games=parseLive(await requests.get(key),p.league).filter(m=>m.providerId===p.providerId);
   const results=new Map(games.map(m=>[JSON.stringify([m.home,m.away,m.kickoff,m.status,m.score??null,m.regulationFinal]),m]));
   if(results.size>1){conflicts++;ledger.noteRecovery(p.id,now,'conflicting provider results');continue;}
   const match=[...results.values()];
   const count=ledger.reconcile(match,now);
   settled+=count;
   const byId=match[0];
   const note=!byId?(p.recoveryState||'not found'):(byId.home!==p.home||byId.away!==p.away)?'identity mismatch':byId.kickoff!==p.kickoff?'rescheduled':byId.status==='finished'?(count?'settled':byId.regulationFinal?'settlement rejected':'non-regulation final'):byId.status;
   if(byId?.status==='postponed')postponed++;
   if(byId?.status==='cancelled')cancelled++;
   ledger.noteRecovery(p.id,now,note);
  }catch(error){errors++;const reason='provider error: '+String(error?.message||error).slice(0,120);ledger.noteRecovery(p.id,now,reason);console.warn('Result recovery failed for',p.id,reason);}
 }
 return {checked,settled,errors,postponed,cancelled,unsupported,deferred,conflicts,providerRequests:requests.size};
}
