async function published(url,parse){
 const response=await fetch(url,{signal:AbortSignal.timeout(4500),headers:{'Accept':'text/html,text/csv,*/*'}});
 if(!response.ok)throw Error('Publisher unavailable');
 return parse(await response.text());
}
let lastRefresh=0;
async function schedule(request,env){
 const cache=globalThis.caches?.default;
 const key=new Request(new URL('/schedule?model=learned-v2',request.url));
 const now=new Date(),stamp=now.toISOString();
 // Re-analysis: bypass the cache, but at most once a minute so the publishers are not hammered.
 const forced=new URL(request.url).searchParams.get('refresh')==='1'&&Date.now()-lastRefresh>60000;
 if(forced)lastRefresh=Date.now();
 const feed=await liveFeed(env);
 const saved=forced?null:await cache?.match(key).catch(()=>null);if(saved){const p=await saved.json();return Response.json({...p,matches:mergeLive(p.matches,feed),feed},{headers:{"Cache-Control":"no-store"}})}
 const [scheduleResult,statsResult]=await Promise.allSettled([
  published(fixtureURL,html=>{const list=parseSchedule(html);if(list.length<250)throw Error('Incomplete fixture page');return list}),
  published(statsURL,csv=>({table:resultsTable(csv),scores:resultScores(csv)}))
 ]);
 const fresh=scheduleResult.status==='fulfilled',statsFresh=statsResult.status==='fulfilled';
 const games=fresh?scheduleResult.value:verifiedFixtures,table=statsFresh?statsResult.value.table:initialTable;
 const matches=forecastList(games,table,stamp,statsFresh?statsResult.value.scores:new Map());
 const payload={matches,analysedAt:stamp,fixtureDate:fresh?stamp:snapshotDate,statsDate:statsFresh?stamp:snapshotDate,fixtureURL,statsURL:statsFresh?statsURL:tableURL,fresh,evaluation:evaluation()};
 const result=Response.json(payload,{headers:{'Cache-Control':'public, max-age='+(fresh&&statsFresh?1800:300)}});
 await cache?.put(key,result.clone()).catch(()=>{});return Response.json({...payload,matches:mergeLive(matches,feed),feed},{headers:{"Cache-Control":"no-store"}});
}
function forecastList(games,table,stamp,scores=new Map()){
 return games.map(game=>{const score=scores.get(game.home+"|"+game.away);return {...game,league:"Premier League",status:score?"finished":game.kickoff>stamp?"upcoming":"unknown",score,...predict(game.home,game.away,table)}});
}
export default {async scheduled(event,env,ctx){ctx.waitUntil(liveFeed(env,true));},async fetch(request,env){
 const path=new URL(request.url).pathname;
 if(path==='/health'){
  const feed=await liveFeed(env);
  return Response.json({worker:'Touchline live-score worker',heartbeat:new Date().toISOString(),feedOnline:feed.online,checkedAt:feed.checkedAt,lastSuccess:feed.lastSuccess,providers:feed.providers||[]},{headers:{'Cache-Control':'no-store'}});
 }
 if(path==='/sync'){
  const secret=new URL(request.url).searchParams.get('token');
  if(env?.WORKER_SYNC_SECRET&&secret!==env.WORKER_SYNC_SECRET)return new Response('Unauthorized',{status:401});
  return Response.json({heartbeat:new Date().toISOString(),feed:await liveFeed(env,true)},{headers:{'Cache-Control':'no-store'}});
 }
 if(path==='/schedule')return schedule(request,env);
 if(path!=='/')return new Response('Not found',{status:404});
 const data={matches:forecastList(verifiedFixtures,initialTable,new Date().toISOString()),analysedAt:snapshotDate,fixtureDate:snapshotDate,statsDate:snapshotDate,fixtureURL,statsURL:tableURL,fresh:false,evaluation:evaluation()};
 return new Response(page.replace('__SCHEDULE__',()=>JSON.stringify(data)),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}});
}};
