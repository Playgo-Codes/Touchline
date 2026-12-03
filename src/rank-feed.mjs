import {saveRankHistory} from './rank-history.mjs';
import {competitionMetrics} from './competition-rank.mjs';
import {feedLeagues} from './live.mjs';
import {rankTeams} from './team-rank.mjs';
export async function readTeamRank(request,env,now=Date.now()){
 const league=new URL(request.url).searchParams.get('league');
 if(!feedLeagues.some(([name])=>name===league))return Response.json({error:'Invalid competition'},{status:400});
 const year=new Date(now).getUTCFullYear(),from=now-365*86400000;
 const keys=['expanded-history:'+league,...[year,year-1,year-2].map(y=>'history:'+league+':'+y)];
 try{
 const sources=await Promise.all(keys.map(k=>env.LIVE_CACHE.get(k,'json')));
 const rows=sources.flatMap(s=>Array.isArray(s?.matches)?s.matches:[]).filter(m=>m.league===league&&Date.parse(m.date)>=from&&Date.parse(m.date)<now&&m.provenance?.provider==='ESPN'&&m.provenance?.recordId);
 const result=rankTeams(rows);
 return Response.json({league,method:result.method,minMatches:result.minMatches,from:new Date(from).toISOString(),to:new Date(now).toISOString(),scope:'Available verified-provider records in trailing 365 days; coverage incomplete',conflicts:result.conflicts,teams:result.groups[league]||[]},{headers:{'Cache-Control':'public, max-age=300'}});
 }catch{return Response.json({error:'Ranking evidence unavailable'},{status:503});}
}

export async function monitorTeamRank(env,storage,now=Date.now()){
 const slot=Math.floor(now/300000),prior=await storage.get('rank-monitor');
 if(prior?.slot===slot)return prior;
 const index=slot%feedLeagues.length,league=feedLeagues[index][0];
 const response=await readTeamRank(new Request('https://internal/team-rank?league='+encodeURIComponent(league)),env,now);
 const result=await response.json();
 const receipt={slot,league,state:!response.ok?'failed':result.teams.some(t=>t.rank!==null)?'completed':'insufficient evidence',ranked:response.ok?result.teams.filter(t=>t.rank!==null).length:null,checkedAt:new Date(now).toISOString()};
 if(response.ok){const history=await saveRankHistory(storage,'team:'+league,result.method,result.teams,now);await storage.put('rank-movement:'+league,history);await storage.put('rank-snapshot:'+league,result);await storage.put('competition-rank:'+league,{...competitionMetrics(result),checkedAt:receipt.checkedAt});}

 await storage.put('rank-monitor',receipt);return receipt;
}
export async function readCompetitionRanks(storage){
 const rows=await Promise.all(feedLeagues.map(async ([league])=>await storage.get('competition-rank:'+league)||{league,state:'waiting',strengthRank:null}));
 return Response.json({competitions:rows,scope:'Descriptive parity only; no international strength ranking'},{headers:{'Cache-Control':'no-store'}});
}
