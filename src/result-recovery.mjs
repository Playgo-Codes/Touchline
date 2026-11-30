import {feedLeagues,parseLive} from './live.mjs';
export async function recoverResults(ledger,now=Date.now(),fetcher=fetch){
 const pending=ledger.recoveryCandidates(now);
 let checked=0,settled=0,errors=0,postponed=0,cancelled=0;
 for(const p of pending){
  const leagueId=feedLeagues.find(([name])=>name===p.league)?.[1];
  if(!leagueId)continue;
  checked++;
  try{
   const day=p.kickoff.slice(0,10).replaceAll('-','');
   const r=await fetcher('https://site.api.espn.com/apis/site/v2/sports/soccer/'+leagueId+'/scoreboard?dates='+day+'&limit=200',{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
   if(!r.ok)throw Error('HTTP '+r.status);
   const games=parseLive(await r.json(),p.league).filter(m=>m.providerId===p.providerId);
   const count=ledger.reconcile(games,now);
   settled+=count;
   const match=games.find(m=>m.home===p.home&&m.away===p.away);
   if(match?.status==='postponed')postponed++;
   if(match?.status==='cancelled')cancelled++;
   ledger.noteRecovery(p.id,now,match?(match.kickoff!==p.kickoff?'rescheduled':match.status==='finished'?(count?'settled':match.regulationFinal?'settlement rejected':'non-regulation final'):match.status):'not found');
  }catch{errors++;ledger.noteRecovery(p.id,now,'provider error');}
 }
 return {checked,settled,errors,postponed,cancelled};
}
