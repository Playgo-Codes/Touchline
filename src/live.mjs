import {cleanTeamName} from './team-name.mjs';
// Live coverage: online when most leagues respond. A few persistently offline leagues
// should not mark the whole feed degraded; the offline leagues are listed instead.
// 400/404 from a league scoreboard means the endpoint is not supported for that league.
// It is not an outage and is excluded from coverage.
export function isUnsupportedProvider(result){return !result?.ok&&[400,404].includes(result?.status)}
export function liveCoverageState(reachable,total,threshold=0.8){
 if(!total||reachable===0)return 'offline';
 return reachable/total>=threshold?'online':'degraded';
}
export const feedLeagues=[
 // --- Major European domestic leagues ---
 ['Premier League','eng.1'],['La Liga','esp.1'],['Bundesliga','ger.1'],['Serie A','ita.1'],
 ['Ligue 1','fra.1'],['Eredivisie','ned.1'],['Primeira Liga','por.1'],
 ['EFL Championship','eng.2'],['Scottish Premiership','sco.1'],['Belgian Pro League','bel.1'],['Turkish Super Lig','tur.1'],
 // --- Additional European domestic leagues ---
 ['Greek Super League','gre.1'],['Swiss Super League','sui.1'],['Austrian Bundesliga','aut.1'],
 ['Polish Ekstraklasa','pol.1'],['Danish Superliga','den.1'],['Norwegian Eliteserien','nor.1'],
 ['Swedish Allsvenskan','swe.1'],['Czech First League','cze.1'],['Croatian HNL','cro.1'],
 ['Ukrainian Premier League','ukr.1'],['Russian Premier League','rus.1'],
 // --- European domestic cups ---
 ['FA Cup','eng.fa'],['EFL Cup','eng.league_cup'],
 ['Copa del Rey','esp.copa_del_rey'],['Coppa Italia','ita.coppa_italia'],
 ['DFB Pokal','ger.dfb_pokal'],['Coupe de France','fra.coupe_de_france'],
 ['KNVB Beker','ned.knvb_beker'],['Taca de Portugal','por.taca_de_portugal'],
 ['Turkiye Kupasi','tur.kupasi'],['Scottish Cup','sco.scottish_cup'],
 ['Belgian Cup','bel.belgian_cup'],
 // --- UEFA club competitions ---
 ['UEFA Champions League','uefa.champions'],['UEFA Europa League','uefa.europa'],['UEFA Conference League','uefa.europa.conf'],
 ['UEFA Nations League','uefa.nations'],['UEFA European Championship','uefa.euro'],
 // --- International (FIFA / confederations) ---
 ['FIFA World Cup','fifa.world'],['FIFA U-17 World Cup','fifa.u17'],['FIFA U-20 World Cup','fifa.u20'],
 ['Copa Libertadores','conmebol.libertadores'],['Copa Sudamericana','conmebol.sudamericana'],
 ['AFC Asian Cup','afc.asian_cup'],
 // --- CAF ---
 ['CAF Champions League','caf.champions'],['CAF Confederation Cup','caf.confed'],['Africa Cup of Nations','caf.nations'],
 // --- Middle East / Asia ---
 ['Saudi Pro League','ksa.1'],['Kings Cup','ksa.king_cup'],
 // --- Americas ---
 ['MLS','usa.1'],['Liga MX','mex.1'],['Argentine Liga Profesional','arg.1'],['Brasileirao','bra.1'],
 // --- Asia-Pacific ---
 ['J1 League','jpn.1'],['K League 1','kor.1'],['A-League','aus.1'],
 // --- Africa domestic ---
 ['Egyptian Premier League','egy.1'],['South African PSL','rsa.1']
];
let liveMemory=null,livePending=null;
export function parseLive(payload,league){
 if(!Array.isArray(payload.events))throw Error('Invalid scoreboard');
 return payload.events.flatMap(e=>{
  const c=e.competitions?.[0],t=c?.status?.type;
  const h=c?.competitors?.find(x=>x.homeAway==='home'),a=c?.competitors?.find(x=>x.homeAway==='away');
  const home=cleanTeamName(h?.team?.displayName||h?.team?.shortDisplayName),away=cleanTeamName(a?.team?.displayName||a?.team?.shortDisplayName);
  if(!home||!away||!t||!Number.isFinite(Date.parse(e.date)))return [];
  const stage=e.season?.slug|| (Array.isArray(c?.notes)?c.notes.map(n=>n?.headline||n?.type?.text).filter(v=>typeof v==='string'&&v.trim()).join(' · ')||null:null);
  let status='unknown';
  if(t.name==='STATUS_POSTPONED')status='postponed';
  else if(t.name==='STATUS_CANCELED'||t.name==='STATUS_CANCELLED')status='cancelled';
  else if(t.name==='STATUS_SUSPENDED')status='suspended';
  else if(['STATUS_FINAL','STATUS_FULL_TIME'].includes(t.name)&&t.completed!==false)status='finished';
  else if(t.state==='post'||t.completed)status='unknown';
  else if(t.state==='in')status='live';
  else if(t.state==='pre'&&t.name==='STATUS_SCHEDULED')status='upcoming';
  const scores=[h.score,a.score],numericScores=scores.map(Number);
  const score=scores.every(x=>/^\d+$/.test(String(x)))&&numericScores.every(Number.isSafeInteger)&&['live','finished'].includes(status)?numericScores:undefined;
  const rawClock=String(c.status?.displayClock||t.shortDetail||'').trim();const clock=rawClock.match(/^(\d{1,3})(?:\+(\d{1,2}))?(?:['’]|:\d{2})?$/);const minute=status==='live'&&clock?Number(clock[1]):null;
  const period=Number(c.status?.period);const half=status==='live'?(/half.?time/i.test([t.name,t.description,t.shortDetail].join(' '))?'HT':period===1?'H1':period===2?'H2':period===3?'ET1':period===4?'ET2':null):null;
  const matchClock=minute===null?null:String(minute)+(clock[2]?'+'+clock[2]:'');
  const neutralSite=c?.neutralSite===true||c?.venue?.neutral===true?true:c?.neutralSite===false||c?.venue?.neutral===false?false:null;
  return [{league,home,away,kickoff:new Date(e.date).toISOString(),status,score,minute:minute??null,matchClock,half,providerId:String(e.id||''),homeProviderTeamId:/^\d+$/.test(String(h?.team?.id||''))?String(h.team.id):null,awayProviderTeamId:/^\d+$/.test(String(a?.team?.id||''))?String(a.team.id):null,neutralSite,stage,season:Number.isInteger(e.season?.year)?e.season.year:null,provider:'ESPN',providerStatus:t.name,regulationFinal:status==='finished'&&!(Number.isFinite(period)&&period>2)&&!/extra time|penalt|shootout|aet/i.test([t.detail,t.description,t.shortDetail].join(' '))}];
 });
}
async function fetchLeague(league,id,date=null){
 const url=`https://site.api.espn.com/apis/site/v2/sports/soccer/${id}/scoreboard${date?'?dates='+date+'&limit=200':''}`;
 let attempt=0,delay=750;
 while(attempt<3){
  attempt++;
  try{
   const r=await fetch(url,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json','User-Agent':'Touchline/1.0'}});
   if(!r.ok){const error=Error(`HTTP ${r.status}`);error.status=r.status;const retry=r.headers?.get('Retry-After');error.retryAfterMs=retry?Math.max(0,Number.isFinite(Number(retry))?Number(retry)*1000:Date.parse(retry)-Date.now()):0;error.retryable=r.status>=500;throw error}
   return {league,ok:true,games:parseLive(await r.json(),league)};
  }catch(error){
   if(attempt===3||error.retryable===false)return {league,ok:false,error:error.message||'Provider unavailable',status:error.status,retryAfterMs:error.retryAfterMs,games:[]};
   await new Promise(resolve=>setTimeout(resolve,delay));delay*=2;
  }
 }
}
export function feedFreshness(feed,now=Date.now()){
 const age=now-Date.parse(feed.checkedAt||'');
 if(!Number.isFinite(age)||age>150000)return {...feed,online:false,state:'stale',games:(feed.games||[]).map(g=>({...g,stale:true})),providers:(feed.providers||[]).map(p=>({...p,online:false,stale:true}))};
 return feed;
}
export async function liveFeed(env,force=false,storage=null){
 if(!storage&&env?.SYNC_COORDINATOR&&!force){try{const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const r=await stub.fetch('https://internal/scoreboard');if(!r.ok)throw Error('Scoreboard unavailable');return feedFreshness(await r.json());}catch{return {online:false,state:'waiting',checkedAt:null,lastSuccess:null,games:[],providers:[]};}}
 if(livePending)return livePending;
 livePending=(async()=>{
  let saved=liveMemory;
  try{const persisted=storage?await storage.get('scoreboard-v1')||await env?.LIVE_CACHE?.get('scoreboard','json'):await env?.LIVE_CACHE?.get('scoreboard','json');if(persisted&&(!saved||Date.parse(persisted.checkedAt)>Date.parse(saved.checkedAt)))saved=persisted}catch(error){console.error('Live feed KV read failed',error?.message||'Unknown error')}
  if(!force&&saved)return feedFreshness(saved);
  if(!force&&env?.LIVE_CACHE)return {online:false,state:'waiting',checkedAt:null,lastSuccess:null,games:[],providers:[]};
  const results=[];
  const prior=league=>saved?.providers?.find(p=>p.league===league);
  const poll=async(league,id,date=null)=>{const p=prior(league);if(Date.parse(p?.retryAt)>Date.now())return {league,ok:false,skipped:true,error:p.lastError,games:[]};return fetchLeague(league,id,date);};
  for(let i=0;i<feedLeagues.length;i+=5)results.push(...await Promise.all(feedLeagues.slice(i,i+5).map(([league,id])=>poll(league,id))));
  const success=results.filter(r=>r.ok);
  const games=results.flatMap(r=>r.ok?r.games.map(g=>({...g,stale:false})): (saved?.games||[]).filter(g=>g.league===r.league).map(g=>({...g,stale:true})));
  const now=new Date().toISOString();
  // One historical request per cycle, rotating leagues and the last seven UTC dates.
  const slot=Math.floor(Date.parse(now)/60000);
  const [historyLeague,historyId]=feedLeagues[slot%feedLeagues.length];
  const historyDate=new Date(Date.parse(now)-(1+Math.floor(slot/feedLeagues.length)%7)*86400000).toISOString().slice(0,10).replace(/-/g,'');
  const current=results.find(r=>r.league===historyLeague);
  const historical=current?.ok?await poll(historyLeague,historyId,historyDate):{ok:false,games:[],error:'Current provider unavailable'};
  const currentIds=new Set(games.map(g=>JSON.stringify([g.league,g.providerId])));
  if(historical.ok)for(const g of historical.games){const key=JSON.stringify([g.league,g.providerId]);if(g.providerId&&g.status==='finished'&&Array.isArray(g.score)&&!currentIds.has(key)){games.push({...g,stale:false});currentIds.add(key);}}
  // Keep provider-confirmed finals when the default scoreboard rolls to a new day.
  const ids=new Set(games.map(g=>JSON.stringify([g.league,g.providerId])));
  for(const g of saved?.games||[]){const id=JSON.stringify([g.league,g.providerId]);const t=Date.parse(g.kickoff);if(g.providerId&&(['postponed','cancelled','suspended'].includes(g.status)||(g.status==='finished'&&Array.isArray(g.score)&&g.score.length===2&&g.score.every(n=>Number.isInteger(n)&&n>=0)&&t<=Date.parse(now)))&&t>=Date.parse(now)-7*86400000&&t<=Date.parse(now)+14*86400000&&!ids.has(id)){games.push({...g,stale:true});ids.add(id);}}
  const next={
   online:success.length>0,
   state:liveCoverageState(success.length,results.filter(r=>!isUnsupportedProvider(r)).length),
   checkedAt:now,
   lastSuccess:success.length>0?now:saved?.lastSuccess||null,
   freshnessSuccess:success.length>0,
   historyRecovery:{league:historyLeague,date:historyDate,ok:historical.ok,count:historical.games.filter(g=>g.status==='finished').length,error:historical.error||null},
   games,
   providers:results.map(r=>({league:r.league,online:r.ok,unsupported:isUnsupportedProvider(r),consecutiveFailures:r.ok?0:(prior(r.league)?.consecutiveFailures||0)+Number(!r.skipped),retryAt:r.ok?null:r.skipped?prior(r.league)?.retryAt||null:providerRetryAt(r,prior(r.league),Date.parse(now)),lastError:r.error||null,matchCount:games.filter(g=>g.league===r.league).length,lastSuccess:r.ok?now:saved?.providers?.find(p=>p.league===r.league)?.lastSuccess||null}))
  };
  liveMemory=next;
  try{if(storage){await storage.put('scoreboard-v1',next);next.persisted=true}else if(env?.LIVE_CACHE){await env.LIVE_CACHE.put('scoreboard',JSON.stringify(next),{expirationTtl:86400});next.persisted=true}}catch(error){console.error('Live feed KV write failed',error?.message||'Unknown error')}
  return next;
 })();
 try{return await livePending}finally{livePending=null}
}
const aliases={'tottenham hotspur':'tottenham','brighton & hove albion':'brighton','afc bournemouth':'bournemouth','man city':'manchester city','man united':'manchester united','leeds':'leeds united','newcastle':'newcastle united'};
const norm=n=>{const k=n.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();return aliases[k]||k};
export function mergeLive(matches,feed){
 const out=matches.map(m=>({...m}));
 const seen=new Set();
 for(const g of feed.games||[]){
  const id=g.providerId?g.league+'|'+g.providerId:null;
  if(id&&seen.has(id))continue;
  if(id)seen.add(id);
  const i=out.findIndex(m=>m.league===g.league&&((g.providerId&&m.providerId===g.providerId)||(norm(m.home)===norm(g.home)&&norm(m.away)===norm(g.away)&&Math.abs(Date.parse(m.kickoff)-Date.parse(g.kickoff))<48*3600000)));
  const game={...g};
  if(game.stale&&(game.status==='live'||(game.status==='upcoming'&&Date.parse(game.kickoff)<=Date.now())))game.status='unknown';
  if(i<0)out.push({...game,analysisPending:true});
  else {
   const previous=out[i];
   const changed=(previous.model||previous.cafShadow||previous.competitionShadow)&&(previous.providerId!==game.providerId||previous.kickoff!==game.kickoff||norm(previous.home)!==norm(game.home)||norm(previous.away)!==norm(game.away)||(previous.homeProviderTeamId&&game.homeProviderTeamId&&previous.homeProviderTeamId!==game.homeProviderTeamId)||(previous.awayProviderTeamId&&game.awayProviderTeamId&&previous.awayProviderTeamId!==game.awayProviderTeamId));
   out[i]={...previous,...game,home:previous.home,away:previous.away,homeProviderTeamId:game.homeProviderTeamId??previous.homeProviderTeamId??null,awayProviderTeamId:game.awayProviderTeamId??previous.awayProviderTeamId??null,...(changed||game.stale||game.status!=='upcoming'?{cafShadow:null,competitionShadow:null}:{}),...(changed?{analysisPending:true,verification:{passed:false},predictionReason:'Fixture identity or kickoff changed; awaiting new forecast'}:{})};
  }
 }
 return out.map(m=>m.status==='live'?m:{...m,minute:null,matchClock:null,half:null}).sort((a,b)=>a.kickoff.localeCompare(b.kickoff));
}

export function providerRetryAt(result,previous,now){
 if(result.ok)return null;
 const failures=Math.max(0,Number(previous?.consecutiveFailures)||0);
 const status=result.status;
 const transient=status>=500||status===undefined;
 if(![401,403,429].includes(status)&&!(transient&&failures>=1))return null;
 const base=[401,403].includes(status)?300000:120000;
 const delay=Math.max(Number(result.retryAfterMs)||0,Math.min(1800000,base*2**Math.min(failures,4)));
 return new Date(now+delay).toISOString();
}
