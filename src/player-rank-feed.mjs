import {rankSlot} from "./rank-run.mjs";
import {rankAppearances} from './appearance-rank.mjs';
import {collectPlayerEvidence} from './player-evidence.mjs';
import {saveRankHistory} from './rank-history.mjs';
import {feedLeagues} from './live.mjs';
import {rankPlayers,rankGlobalPlayers} from './player-rank.mjs';
async function evidenceByLeague(cache,leagues,prefix){
 const records=await cache.get(leagues.map(name=>prefix+name),'json');
 return leagues.map(name=>({name,evidence:records.get(prefix+name)}));
}
export async function readPlayerRank(request,env){
 const league=new URL(request.url).searchParams.get('league')||'All competitions';
 if(league!=='All competitions'&&!feedLeagues.some(([name])=>name===league))return Response.json({error:'Invalid competition'},{status:400});
 try{
 const leagues=league==='All competitions'?feedLeagues.map(([name])=>name):[league];
 const sources=await evidenceByLeague(env.LIVE_CACHE,leagues,'player-rank-evidence:v1:');
 const rows=sources.flatMap(({name,evidence})=>(Array.isArray(evidence?.rows)?evidence.rows:[]).filter(r=>r.league===name&&r.provenance?.provider==='ESPN'));
 const result=league==='All competitions'?rankGlobalPlayers(rows):rankPlayers(rows);
 const appearanceSources=await evidenceByLeague(env.LIVE_CACHE,leagues,'player-appearance-evidence:v1:');
 const appearanceRows=appearanceSources.flatMap(({name,evidence})=>(evidence?.rows||[]).filter(r=>r.league===name&&r.provenance?.provider==='ESPN'&&r.scope==='experimental competition roster totals'&&Date.parse(r.provenance.retrievedAt)>Date.now()-7*86400000));
 const appearanceRanking=rankAppearances(appearanceRows);
 return Response.json({league,...result,appearanceRanking:{...appearanceRanking,coveredCompetitions:new Set(appearanceRows.map(r=>r.league)).size},coveredCompetitions:sources.filter(s=>s.evidence?.rows?.length).length,requestedCompetitions:leagues.length,state:(result.groups.length||appearanceRanking.groups.length)?'experimental':'insufficient evidence',scope:'Position and season specific; provider coverage not established'},{headers:{'Cache-Control':'public, max-age=300'}});
 }catch{return Response.json({error:'Player evidence unavailable'},{status:503});}
}
export async function monitorPlayerRank(env,storage,now=Date.now()){
 const slot=rankSlot(now),prior=await storage.get("player-rank-monitor");
 if(prior?.slot===slot)return prior;
 const rotation=['All competitions',...feedLeagues.map(([name])=>name)];
 const league=rotation[slot%rotation.length];
 let collection=null;if(league!=='All competitions'){try{collection=await collectPlayerEvidence(env,storage,league,now);}catch{collection={state:'failed',rows:0};}}
 const response=await readPlayerRank(new Request('https://internal/player-rank?league='+encodeURIComponent(league)),env);
 const result=await response.json();
 const receipt={slot,league,collection,state:response.ok?result.state:'failed',ranked:response.ok?result.groups.flat().length:null,appearanceRanked:response.ok?result.appearanceRanking.groups.flat().length:null,appearanceCoverage:response.ok?result.appearanceRanking.coveredCompetitions:null,checkedAt:new Date(now).toISOString()};
 if(response.ok){for(const group of result.groups){if(group.length){const scope=JSON.stringify([league,group[0].season,group[0].position]);const history=await saveRankHistory(storage,'player:'+scope,result.method,group,now);await storage.put('player-rank-movement:'+scope,history);}}}

 if(response.ok){for(const group of result.appearanceRanking.groups){if(!group.length)continue;const scope=JSON.stringify([league,group[0].season,group[0].position]);const history=await saveRankHistory(storage,'appearance:'+scope,result.appearanceRanking.method,group,now);await storage.put('appearance-rank-movement:'+scope,history);}}
 await storage.put('player-rank-monitor',receipt);return receipt;
}
