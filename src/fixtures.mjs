import {parseLive,feedLeagues,mergeLive} from './live.mjs';
const key='fixtures-v2';
export function fixtureURL(id,now=Date.now(),withLimit=true){
 const day=t=>new Date(t).toISOString().slice(0,10).replace(/-/g,'');
 return 'https://site.api.espn.com/apis/site/v2/sports/soccer/'+id+'/scoreboard?dates='+day(now)+(withLimit?'&limit=200':'');
}
export async function syncFixtures(env,now=Date.now(),fetcher=fetch){
 const [league,id]=feedLeagues[Math.floor(now/60000)%feedLeagues.length];
 const cacheKey=key+':'+id;
 const old=await env.LIVE_CACHE.get(cacheKey,'json');
 if(old?.lastSuccess&&now-Date.parse(old.lastSuccess)<10800000&&old.online)return {state:'cached',skipReason:'fixture-cache-fresh'};
 if(old&&!old.online&&now-Date.parse(old.checkedAt)<3600000)return {state:'cached',skipReason:'provider-backoff'};
 const checkedAt=new Date(now).toISOString();
 let next;
 try{
  const results=[],failures=[];
  for(let offset=0;offset<=14;offset+=5){
   const batch=Array.from({length:Math.min(5,15-offset)},(_,i)=>now+(offset+i)*86400000);
   const rows=await Promise.allSettled(batch.map(async date=>{
    let r=await fetcher(fixtureURL(id,date),{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
    // Some league endpoints reject the limit parameter with 400; retry once without it.
    if(r.status===400)r=await fetcher(fixtureURL(id,date,false),{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
    if(!r.ok)throw Error('HTTP '+r.status+' for '+new Date(date).toISOString().slice(0,10));
    return parseLive(await r.json(),league).map(g=>({...g,fixtureVerifiedAt:checkedAt}));
   }));
   for(const row of rows){if(row.status==='fulfilled')results.push(...row.value);else failures.push(String(row.reason?.message||row.reason));}
   if(failures.some(e=>/HTTP (403|429)/.test(e)))break;
  }
  const games=[...new Map(results.filter(g=>g.status==='upcoming'&&Date.parse(g.kickoff)>now&&Date.parse(g.kickoff)<=now+14*86400000).map(g=>[g.providerId||g.home+'|'+g.away+'|'+g.kickoff,g])).values()];
  if(failures.length){const merged=new Map((old?.games||[]).map(g=>[g.providerId||g.home+'|'+g.away+'|'+g.kickoff,g]));for(const g of games)merged.set(g.providerId||g.home+'|'+g.away+'|'+g.kickoff,g);next={league,online:false,checkedAt,lastSuccess:old?.lastSuccess||null,games:[...merged.values()].filter(g=>Date.parse(g.kickoff)>now),lastError:failures[0].slice(0,200),partial:true};}else next={league,online:true,checkedAt,lastSuccess:checkedAt,games,lastError:null};
 }catch(e){next={league,online:false,checkedAt,lastSuccess:old?.lastSuccess||null,games:old?.games||[],lastError:String(e.message).slice(0,200)}}
 await env.LIVE_CACHE.put(cacheKey,JSON.stringify(next),{expirationTtl:86400});
 return next.online?{state:'completed',processedCount:next.games.length}:{state:'failed',failureReason:next.lastError};
}
export async function fixtureFeed(env,now=Date.now()){
 const rows=[];
 for(let start=0;start<feedLeagues.length;start+=12){
  const group=feedLeagues.slice(start,start+12);
  const keys=group.map(([,id])=>key+':'+id);
  const records=await env.LIVE_CACHE.get(keys,'json').catch(()=>null);
  rows.push(...group.map(([league],i)=>records?.get(keys[i])||{league,online:false,games:[]}));
 }
 const providers=rows.map(({games,...r})=>({...r,matchCount:games.length,online:!!r.online&&now-Date.parse(r.lastSuccess)<14400000}));
 const games=rows.flatMap((r,i)=>r.games.filter(g=>Date.parse(g.kickoff)>now).map(g=>({...g,stale:g.fixtureVerifiedAt?(!Number.isFinite(Date.parse(g.fixtureVerifiedAt))||Date.parse(g.fixtureVerifiedAt)>now||now-Date.parse(g.fixtureVerifiedAt)>=14400000):!providers[i].online})));
 return {providers,games};
}
export function reconcileFixtures(base,fixtures,live){
 return mergeLive(mergeLive(base,fixtures),live);
}
