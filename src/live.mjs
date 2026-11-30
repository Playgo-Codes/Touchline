const feedLeagues=[
 ['Premier League','eng.1'],['La Liga','esp.1'],['Bundesliga','ger.1'],['Serie A','ita.1'],
 ['Ligue 1','fra.1'],['Eredivisie','ned.1'],['Primeira Liga','por.1'],
 ['UEFA Champions League','uefa.champions'],['UEFA Europa League','uefa.europa'],['UEFA Conference League','uefa.europa.conf']
];
let liveMemory=null,livePending=null;
function parseLive(payload,league){
 if(!Array.isArray(payload.events))throw Error('Invalid scoreboard');
 return payload.events.flatMap(e=>{
  const c=e.competitions?.[0],t=c?.status?.type;
  const h=c?.competitors?.find(x=>x.homeAway==='home'),a=c?.competitors?.find(x=>x.homeAway==='away');
  const home=h?.team?.displayName||h?.team?.shortDisplayName,away=a?.team?.displayName||a?.team?.shortDisplayName;
  if(!home||!away||!t||!Number.isFinite(Date.parse(e.date)))return [];
  let status='unknown';
  if(t.name==='STATUS_POSTPONED')status='postponed';
  else if(t.name==='STATUS_CANCELED'||t.name==='STATUS_CANCELLED')status='cancelled';
  else if(t.name==='STATUS_SUSPENDED')status='suspended';
  else if(t.completed||t.name==='STATUS_FINAL'||t.state==='post')status='finished';
  else if(t.state==='in')status='live';
  else if(t.state==='pre'&&t.name==='STATUS_SCHEDULED')status='upcoming';
  const scores=[h.score,a.score];
  const score=scores.every(x=>/^\d+$/.test(String(x)))&&['live','finished'].includes(status)?[Number(h.score),Number(a.score)]:undefined;
  const minute=t.detail?.match(/\d+/)?.[0]?Number(t.detail.match(/\d+/)[0]):undefined;
  return [{league,home,away,kickoff:new Date(e.date).toISOString(),status,score,minute:minute??null,providerId:String(e.id||''),provider:'ESPN'}];
 });
}
async function fetchLeague(league,id){
 const url=`https://site.api.espn.com/apis/site/v2/sports/soccer/${id}/scoreboard`;
 let attempt=0,delay=750;
 while(attempt<3){
  attempt++;
  try{
   const r=await fetch(url,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json','User-Agent':'Touchline/1.0'}});
   if(!r.ok)throw Error(`HTTP ${r.status}`);
   return {league,ok:true,games:parseLive(await r.json(),league)};
  }catch(error){
   if(attempt===3)return {league,ok:false,error:error.message||'Provider unavailable',games:[]};
   await new Promise(resolve=>setTimeout(resolve,delay));delay*=2;
  }
 }
}
export async function liveFeed(env,force=false){
 if(livePending)return livePending;
 livePending=(async()=>{
  let saved=liveMemory;
  try{saved=(await env?.LIVE_CACHE?.get('scoreboard','json'))||saved}catch(error){console.error('Live feed KV read failed',error?.message||'Unknown error')}
  if(!force&&saved&&Date.now()-Date.parse(saved.checkedAt||'')<55000)return saved;
  const results=await Promise.all(feedLeagues.map(([league,id])=>fetchLeague(league,id)));
  const success=results.filter(r=>r.ok),games=success.flatMap(r=>r.games);
  const now=new Date().toISOString();
  const next={
   online:success.length>0,
   checkedAt:now,
   lastSuccess:success.length>0?now:saved?.lastSuccess||null,
   freshnessSuccess:success.length>0,
   games:success.length>0?games:(saved?.games||[]),
   providers:results.map(r=>({league:r.league,online:r.ok,lastError:r.error||null,matchCount:r.games.length}))
  };
  liveMemory=next;
  try{await env?.LIVE_CACHE?.put('scoreboard',JSON.stringify(next),{expirationTtl:86400})}catch(error){console.error('Live feed KV write failed',error?.message||'Unknown error')}
  return next;
 })();
 try{return await livePending}finally{livePending=null}
}
export function mergeLive(matches,feed){
 const map=new Map(matches.map(m=>[(m.league||'Premier League')+'|'+m.home+'|'+m.away,m]));
 for(const g of feed.games||[]){
  const key=(g.league||'')+'|'+g.home+'|'+g.away,m=map.get(key);
  if(!m||Math.abs(Date.parse(m.kickoff)-Date.parse(g.kickoff))>7*86400000)continue;
  map.set(key,{...m,...g});
 }
 return [...map.values()];
}
