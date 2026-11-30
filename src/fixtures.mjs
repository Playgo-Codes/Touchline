import {parseLive,feedLeagues,mergeLive} from './live.mjs';
const key='fixtures-v1';
export function fixtureURL(id,now=Date.now()){
 const day=t=>new Date(t).toISOString().slice(0,10).replace(/-/g,'');
 return 'https://site.api.espn.com/apis/site/v2/sports/soccer/'+id+'/scoreboard?dates='+day(now)+'-'+day(now+14*86400000)+'&limit=200';
}
export async function syncFixtures(env,now=Date.now(),fetcher=fetch){
 const [league,id]=feedLeagues[Math.floor(now/60000)%feedLeagues.length];
 const cacheKey=key+':'+id;
 const old=await env.LIVE_CACHE.get(cacheKey,'json');
 if(old?.lastSuccess&&now-Date.parse(old.lastSuccess)<900000&&old.online)return;
 const checkedAt=new Date(now).toISOString();
 let next;
 try{
  const r=await fetcher(fixtureURL(id,now),{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
  if(!r.ok)throw Error('HTTP '+r.status);
  const games=parseLive(await r.json(),league).filter(g=>g.status==='upcoming'&&Date.parse(g.kickoff)>now&&Date.parse(g.kickoff)<=now+14*86400000);
  next={league,online:true,checkedAt,lastSuccess:checkedAt,games,lastError:null};
 }catch(e){next={league,online:false,checkedAt,lastSuccess:old?.lastSuccess||null,games:old?.games||[],lastError:String(e.message).slice(0,200)}}
 await env.LIVE_CACHE.put(cacheKey,JSON.stringify(next),{expirationTtl:86400});
}
export async function fixtureFeed(env,now=Date.now()){
 const rows=await Promise.all(feedLeagues.map(async ([league,id])=>{try{return await env.LIVE_CACHE.get(key+':'+id,'json')||{league,online:false,games:[]}}catch{return {league,online:false,games:[]}}}));
 const providers=rows.map(({games,...r})=>({...r,matchCount:games.length,online:!!r.online&&now-Date.parse(r.lastSuccess)<3600000}));
 const games=rows.flatMap((r,i)=>r.games.filter(g=>Date.parse(g.kickoff)>now).map(g=>({...g,stale:!providers[i].online})));
 return {providers,games};
}
export function reconcileFixtures(base,fixtures,live){
 return mergeLive(mergeLive(base,fixtures),live);
}
