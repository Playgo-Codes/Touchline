import {historicalLeagues} from './historical.mjs';

export async function recordHistoryRevision(env,league,scope,updatedAt){
 const revision={league,scope,updatedAt};
 await env.LIVE_CACHE.put('history-revision:'+league+':'+scope,JSON.stringify(revision),{expirationTtl:604800});
 return revision;
}

export async function forecastHistoryRevision(env,matches,now=Date.now()){
 const leagues=[...new Set((matches||[]).filter(match=>match?.status==='upcoming'&&!match.stale&&typeof match.league==='string').map(match=>match.league))].sort();
 const season=new Date(now),year=season.getUTCFullYear()-(season.getUTCMonth()<6?1:0);
 const revisions=await Promise.all(leagues.map(async league=>{
  const scopes=Object.hasOwn(historicalLeagues,league)?[String(year),String(year-1)]:['expanded'];
  return Promise.all(scopes.map(async scope=>await env.LIVE_CACHE.get('history-revision:'+league+':'+scope,'json')));
 }));
 return JSON.stringify(leagues.map((league,index)=>[league,revisions[index]]));
}
