import {rankSlot} from "./rank-run.mjs";
import {competitionStrength} from './competition-strength.mjs';
import {saveRankHistory} from './rank-history.mjs';
import {competitionMetrics} from './competition-rank.mjs';
import {feedLeagues} from './live.mjs';
import {rankTeams} from './team-rank.mjs';
export async function readTeamRank(request,env,now=Date.now()){
 const league=new URL(request.url).searchParams.get('league');
 if(!league)return Response.json({error:'Invalid competition'},{status:400});
 // Gracefully handle leagues not in feedLeagues — return empty result instead of 400
 if(!feedLeagues.some(([name])=>name===league))return Response.json({league,method:'league-points-efficiency-v1',minMatches:10,from:null,to:new Date(now).toISOString(),scope:'Competition not in feed leagues',conflicts:0,verifiedMatches:0,teamsWithRecords:0,lastCollectedAt:null,teams:[]},{headers:{'Cache-Control':'public, max-age=60'}});
 const d=new Date(now),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0),seasonStart=Date.UTC(year,6,1);
 const keys=['expanded-history:'+league,...[year,year-1].map(y=>'history:'+league+':'+y)];
 try{
 const sources=await Promise.all(keys.map(k=>env.LIVE_CACHE.get(k,'json')));
 const history=sources.flatMap(s=>Array.isArray(s?.matches)?s.matches:[]).filter(m=>m.league===league&&Date.parse(m.date)>=seasonStart&&Date.parse(m.date)<now&&m.provenance?.recordId);
 let provider='ESPN',rows=history.filter(m=>m.provenance.provider===provider);
 let result=rankTeams(rows);
 if(!result.groups[league]?.some(team=>team.rank!==null)){
  const domestic=history.filter(m=>m.provenance.provider==='football-data.co.uk'&&m.season===year&&m.home&&m.away).map(m=>({...m,providerId:m.provenance.recordId,homeProviderTeamId:'football-data:'+m.home,awayProviderTeamId:'football-data:'+m.away}));
  const alternative=rankTeams(domestic);
  if(alternative.groups[league]?.some(team=>team.rank!==null)){
   provider='football-data.co.uk';rows=domestic;result=alternative;
  }
 }
 const collection=await env.LIVE_CACHE.get('expanded-history-status:'+league,'json').catch(()=>null);
 return Response.json({league,provider,method:provider==='ESPN'?result.method:result.method+':football-data',minMatches:result.minMatches,from:new Date(seasonStart).toISOString(),to:new Date(now).toISOString(),scope:'Available verified-provider records in the '+year+'/'+String(year+1).slice(-2)+' season; coverage incomplete',conflicts:result.conflicts,verifiedMatches:rows.length,teamsWithRecords:(result.groups[league]||[]).length,lastCollectedAt:provider==='ESPN'?(collection?.lastSuccessfulProcessing||collection?.checkedAt||null):(sources[1]?.retrievedAt||null),teams:result.groups[league]||[]},{headers:{'Cache-Control':'public, max-age=300'}});
 }catch(error){console.error('readTeamRank failed',league,String(error?.message||error).slice(0,200));return Response.json({error:'Ranking evidence unavailable',detail:String(error?.message||error).slice(0,160)},{status:503});}
}

export async function monitorTeamRank(env,storage,now=Date.now()){
 const slot=rankSlot(now),prior=await storage.get("rank-monitor");
 if(prior?.slot===slot)return prior;
 const index=slot%feedLeagues.length,league=feedLeagues[index][0];
 const response=await readTeamRank(new Request('https://internal/team-rank?league='+encodeURIComponent(league)),env,now);
 const result=await response.json();
 const receipt={slot,league,state:!response.ok?'failed':result.teams.some(t=>t.rank!==null)?'completed':'insufficient evidence',ranked:response.ok?result.teams.filter(t=>t.rank!==null).length:null,checkedAt:new Date(now).toISOString()};
 if(response.ok){const history=await saveRankHistory(storage,'team:'+league,result.method,result.teams,now);await storage.put('rank-movement:'+league,history);await storage.put('rank-snapshot:'+league,result);await storage.put('competition-rank:'+league,{...competitionMetrics(result),checkedAt:receipt.checkedAt});}

 await storage.put('rank-monitor',receipt);await storage.put('rank-monitor:'+league,{state:receipt.state,ranked:receipt.ranked,checkedAt:receipt.checkedAt});return receipt;
}
export async function monitorCompetitionStrength(env,storage,now=Date.now()){
 const slot=Math.floor(now/3600000),prior=await storage.get('competition-strength-monitor');
 if(prior?.slot===slot)return prior;
 const d=new Date(now),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0),seasons=[year];
 const domestic=feedLeagues.filter(([,code])=>/^[a-z]+\.[12]$/.test(code));
 const continental=feedLeagues.filter(([,code])=>['uefa.champions','uefa.europa','uefa.europa.conf','caf.champions','caf.confed'].includes(code));
 const membership=new Map(),matches=[];
 const priorMembership=await storage.get('competition-strength-membership')||[];
 const domesticNames=new Set(domestic.map(([name])=>name));
 const remember=(season,id,league)=>{
 if(!seasons.includes(Number(season))||!id||!domesticNames.has(league))return;
 const key=JSON.stringify([String(season),String(id)]);
 if(!membership.has(key))membership.set(key,new Set());
 membership.get(key).add(league);
 };
 for(const [season,id,league] of priorMembership)remember(season,id,league);
 // ESPN fixture IDs share the namespace used by continental result records.
 const feed=await storage.get('scoreboard-v1');
 for(const game of feed?.games||[]){
 if(game.provider!=='ESPN'||!game.providerId||game.status!=='finished')continue;
 remember(game.season,game.homeProviderTeamId,game.league);
 remember(game.season,game.awayProviderTeamId,game.league);
 }
 for(const [league] of domestic){
 const sources=await Promise.all(['expanded-history:'+league,...seasons.map(season=>'history:'+league+':'+season)].map(key=>env.LIVE_CACHE.get(key,'json')));
 for(const m of sources.flatMap(source=>source?.matches||[])){
 if(m.league!==league||m.provenance?.provider!=='ESPN'||!m.provenance.recordId)continue;
 remember(m.season,m.homeProviderTeamId,league);
 remember(m.season,m.awayProviderTeamId,league);
 }
 }
 await storage.put('competition-strength-membership',[...membership].flatMap(([key,leagues])=>[...leagues].map(league=>[...JSON.parse(key),league])));
 for(const [league] of continental){
 const source=await env.LIVE_CACHE.get('expanded-history:'+league,'json');
 for(const m of source?.matches||[]){
 if(m.league!==league||m.provenance?.provider!=='ESPN'||!m.provenance.recordId||!m.providerId||!seasons.map(String).includes(String(m.season)))continue;
 const home=membership.get(JSON.stringify([String(m.season),String(m.homeProviderTeamId)])),away=membership.get(JSON.stringify([String(m.season),String(m.awayProviderTeamId)]));
 if(home?.size!==1||away?.size!==1||[...home][0]===[...away][0])continue;
 matches.push({id:String(m.providerId),season:String(m.season),homeLeague:[...home][0],awayLeague:[...away][0],homeGoals:m.homeGoals,awayGoals:m.awayGoals,verifiedMembership:true,verifiedResult:true});
 }
 }
 const result=competitionStrength(matches);
 const receipt={slot,checkedAt:new Date(now).toISOString(),state:result.groups.some(g=>g.rows.some(r=>r.strengthRank!==null))?'experimental':'insufficient evidence',matchedRecords:matches.length,membershipRecords:membership.size};
 await storage.put('competition-strength-result',{...result,checkedAt:receipt.checkedAt});
 await storage.put('competition-strength-monitor',receipt);return receipt;
}
export async function readCompetitionRanks(storage){
 const rows=await Promise.all(feedLeagues.map(async ([league])=>await storage.get('competition-rank:'+league)||{league,state:'waiting',strengthRank:null}));
 return Response.json({competitions:rows,strength:await storage.get('competition-strength-result')??null,scope:'Domestic parity and separate experimental cross-league results'},{headers:{'Cache-Control':'no-store'}});
}
