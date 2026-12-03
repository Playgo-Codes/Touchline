import {feedLeagues} from './live.mjs';
import {rankPlayers} from './player-rank.mjs';
export async function readPlayerRank(request,env){
 const league=new URL(request.url).searchParams.get('league');
 if(!feedLeagues.some(([name])=>name===league))return Response.json({error:'Invalid competition'},{status:400});
 try{
 const evidence=await env.LIVE_CACHE.get('player-rank-evidence:v1:'+league,'json');
 const rows=(Array.isArray(evidence?.rows)?evidence.rows:[]).filter(r=>r.league===league&&r.provenance?.provider==='ESPN');
 const result=rankPlayers(rows);
 return Response.json({league,...result,state:result.groups.length?'experimental':'insufficient evidence',scope:'Position and season specific; provider coverage not established'},{headers:{'Cache-Control':'public, max-age=300'}});
 }catch{return Response.json({error:'Player evidence unavailable'},{status:503});}
}
export async function monitorPlayerRank(env,storage,now=Date.now()){
 const slot=Math.floor(now/300000),prior=await storage.get('player-rank-monitor');
 if(prior?.slot===slot)return prior;
 const league=feedLeagues[slot%feedLeagues.length][0];
 const response=await readPlayerRank(new Request('https://internal/player-rank?league='+encodeURIComponent(league)),env);
 const result=await response.json();
 const receipt={slot,league,state:response.ok?result.state:'failed',ranked:response.ok?result.groups.flat().length:null,checkedAt:new Date(now).toISOString()};
 if(response.ok)await storage.put('player-rank-snapshot:'+league,result);
 await storage.put('player-rank-monitor',receipt);return receipt;
}
