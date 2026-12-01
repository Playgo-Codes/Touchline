import {feedLeagues} from './live.mjs';
import {readSnapshot,scheduleCacheKey} from './schedule-cache.mjs';
export function parseIntelligence(payload){
 const box=payload?.boxscore;
 const teams=Array.isArray(box?.teams)?box.teams:[];
 const rosters=Array.isArray(payload?.rosters)?payload.rosters:[];
 const competitors=payload?.header?.competitions?.[0]?.competitors;
 const expectedTeamIds=Array.isArray(competitors)?competitors.map(c=>String(c?.team?.id||'')).filter(id=>/^\d+$/.test(id)): [];
 const expectedTeams=new Set(expectedTeamIds);
 const lineups=rosters.flatMap(r=>{
 const players=(Array.isArray(r.roster)?r.roster:[]).filter(p=>p.athlete?.displayName&&typeof p.starter==='boolean').map(p=>({name:p.athlete.displayName,playerId:/^\d+$/.test(String(p.athlete.id||''))?String(p.athlete.id):null,identityState:/^\d+$/.test(String(p.athlete.id||''))?'provider-id':'name-only',starter:p.starter,position:p.position?.abbreviation||null,statistics:Array.isArray(p.stats)?p.stats.filter(s=>typeof s.name==='string'&&s.displayValue!=null).map(s=>({name:s.name,value:String(s.displayValue),scope:'match'})):[]}));
 return players.length?[{team:r.team?.displayName||null,teamId:r.team?.id!=null?String(r.team.id):null,players,formation:typeof r.formation==='string'?r.formation:null}]:[];
 });
 const lineupEvidence=lineups.map(t=>{
  const starters=t.players.filter(p=>p.starter),ids=starters.map(p=>p.playerId);
  const validTeam=expectedTeams.size===2&&expectedTeams.has(t.teamId);
  const complete=validTeam&&starters.length===11&&ids.every(Boolean)&&new Set(ids).size===11;
  return {team:t.team,teamId:t.teamId,starterCount:starters.length,state:complete?'provider-reported':validTeam?'incomplete':'team-identity-unverified',confirmation:'not-independently-confirmed'};
 });
 const rosterCounts=new Map();
 for(const team of lineups)if(team.teamId)rosterCounts.set(team.teamId,(rosterCounts.get(team.teamId)||0)+1);
 const validRosters=lineups.filter(t=>expectedTeams.has(t.teamId)&&rosterCounts.get(t.teamId)===1);
 const validLineups=validRosters.filter(t=>lineupEvidence.some(e=>e.teamId===t.teamId&&e.state==='provider-reported'));
 const statistics=teams.flatMap(t=>Array.isArray(t.statistics)&&t.statistics.length?[{team:t.team?.displayName||null,teamId:t.team?.id!=null?String(t.team.id):null,statistics:t.statistics.filter(s=>typeof s.name==='string'&&s.displayValue!=null).map(s=>({name:s.name,value:String(s.displayValue),scope:'match'}))}]:[]);
 const formations=validRosters.filter(t=>t.team&&t.formation).map(t=>({team:t.team,formation:t.formation}));
 const seenPlayerIds=new Set();
 const playerStatistics=validRosters.flatMap(t=>t.players).filter(p=>{if(!p.playerId||!p.statistics.length||seenPlayerIds.has(p.playerId))return false;seenPlayerIds.add(p.playerId);return true}).length;
 const completeLineups=validLineups.length===2&&new Set(validLineups.map(t=>t.teamId)).size===2&&expectedTeams.size===2;
 const coverage={rosterTeams:new Set(validRosters.map(t=>t.team).filter(Boolean)).size,playersWithStatistics:playerStatistics,playerStatisticsState:playerStatistics?'partial':'unavailable',playerStatisticsScope:'match',formationTeams:new Set(formations.map(t=>t.team)).size,teamStatisticsTeams:new Set(statistics.map(t=>t.team).filter(Boolean)).size,injuryState:'unavailable',suspensionState:'unavailable',usedInProbability:false};
 const events=(Array.isArray(payload?.keyEvents)?payload.keyEvents:[]).flatMap(e=>{const description=typeof e.text==='string'?e.text:typeof e.shortText==='string'?e.shortText:null;const type=e.type?.text; if(!description||typeof type!=='string')return [];return [{type,description,clock:typeof e.clock?.displayValue==='string'?e.clock.displayValue:null,team:e.team?.displayName||null}];}).slice(0,200);
 return {events:{state:events.length?'available':'unavailable',items:events},coverage,players:{state:validRosters.length?'provider-reported':lineups.length?'partial':'unavailable',teams:validRosters},lineups:{evidence:lineupEvidence,state:completeLineups?'available':lineups.length?'partial':'unavailable',teams:validRosters},injuries:{state:'unavailable',reason:'No validated injury feed configured'},tactical:{state:statistics.length||formations.length?'available':'unavailable',statistics,formations}};
}
export async function fetchIntelligence(league,eventId,fetcher=fetch,now=Date.now()){
 const id=feedLeagues.find(([name])=>name===league)?.[1];
 if(!id||!/^\d{1,20}$/.test(eventId))throw Error('Invalid match identity');
 const url='https://site.api.espn.com/apis/site/v2/sports/soccer/'+id+'/summary?event='+eventId;
 const r=await fetcher(url,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
 if(!r.ok){const error=Error('Match intelligence HTTP '+r.status);error.status=r.status;const header=r.headers?.get('Retry-After');if(header){const seconds=Number(header);error.retryAfterMs=Number.isFinite(seconds)?Math.max(0,seconds*1000):Math.max(0,Date.parse(header)-now);}throw error;}
 const payload=await r.json();
 if(String(payload?.header?.id||payload?.header?.competitions?.[0]?.id||'')!==eventId)throw Error('Match identity not verified');
 return {league,eventId,source:url,checkedAt:new Date(now).toISOString(),...parseIntelligence(payload)};
}

const matchKey=match=>JSON.stringify([match.league,String(match.providerId)]);
const validProviderId=value=>/^\d{1,20}$/.test(String(value||''));

export async function collectScheduledMatchIntelligence(env,storage,now=Date.now(),fetcher=fetch){
 if(!env?.LIVE_CACHE||!storage?.get||!storage?.put)throw Error('Match intelligence storage unavailable');
 const checkpoint=await storage.get('match-intelligence-schedule-v1')||{attempts:{},nextAttemptAt:0};
 const nextAttemptAt=Number(checkpoint.nextAttemptAt)||0;
 if(nextAttemptAt>now)return {state:'skipped',skipReason:checkpoint.lastFailure?'Match intelligence provider backoff':'Match intelligence collection not yet due',nextScheduledAt:new Date(nextAttemptAt).toISOString()};
 const raw=await env.LIVE_CACHE.get(scheduleCacheKey,'json');
 const snapshot=readSnapshot(raw,now);
 const recent=(snapshot.matches||[]).filter(match=>{
  const kickoff=Date.parse(match.kickoff);
  return validProviderId(match.providerId)&&Number.isFinite(kickoff)&&kickoff>=now-4*60*60*1000&&kickoff<=now+120*60*1000&&['upcoming','live','finished'].includes(match.status);
 });
 const attempts={...(checkpoint.attempts||{})};
 for(const [key,value] of Object.entries(attempts))if(!Number.isFinite(Date.parse(value.checkedAt))||now-Date.parse(value.checkedAt)>7*86400000)delete attempts[key];
 const lineupCandidates=recent.filter(match=>match.status==='upcoming'&&Date.parse(match.kickoff)>=now-15*60*1000).sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff));
 const playerCandidates=recent.filter(match=>['live','finished'].includes(match.status)).sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff));
 const candidates=[...lineupCandidates,...playerCandidates];
 const selected=candidates.find(match=>{
  const previous=attempts[matchKey(match)];
  if(!previous)return true;
  const age=now-Date.parse(previous.checkedAt);
  if(match.status==='upcoming')return age>=45*60*1000&&previous.lineupState!=='available'&&(previous.lineupAttempts||0)<3;
  return age>=30*60*1000&&previous.playerStatistics===0&&(previous.playerAttempts||0)<3;
 });
 if(!selected){
  const next=now+15*60*1000;
  await storage.put('match-intelligence-schedule-v1',{...checkpoint,attempts,nextAttemptAt:next,lastCheck:new Date(now).toISOString(),skipReason:recent.length?'No fixture is due for another evidence check':'No fixture in the collection window'});
  return {state:'skipped',skipReason:recent.length?'No fixture is due for another evidence check':'No fixture in the collection window',nextScheduledAt:new Date(next).toISOString()};
 }
 const key=matchKey(selected),prior=attempts[key]||{playerAttempts:0,lineupAttempts:0};
 const isUpcoming=selected.status==='upcoming';
 let intelligence;
 try{
  intelligence=await fetchIntelligence(selected.league,String(selected.providerId),fetcher,now);
 }catch(error){
  const consecutiveFailures=(Number.isSafeInteger(checkpoint.consecutiveFailures)?Math.max(0,checkpoint.consecutiveFailures):0)+1;
  const rateLimited=error?.status===429;
  const delay=Math.max(Number.isFinite(error?.retryAfterMs)?error.retryAfterMs:0,Math.min(6*60*60*1000,(rateLimited?30:15)*60*1000*2**Math.min(consecutiveFailures-1,7)));
  const next=now+delay;
  if(!rateLimited)attempts[key]={...prior,checkedAt:new Date(now).toISOString(),...(isUpcoming?{lineupState:'unavailable',lineupAttempts:(prior.lineupAttempts||0)+1}:{playerStatistics:0,playerAttempts:(prior.playerAttempts||0)+1})};
  const failureReason=String(error?.message||error).slice(0,160);
  await storage.put('match-intelligence-schedule-v1',{...checkpoint,attempts,nextAttemptAt:next,lastCheck:new Date(now).toISOString(),lastFailure:failureReason,consecutiveFailures,lastMatch:{league:selected.league,eventId:String(selected.providerId),kickoff:selected.kickoff}});
  const base={matchCount:1,matchesChecked:0,league:selected.league,source:'ESPN',eventId:String(selected.providerId),nextScheduledAt:new Date(next).toISOString(),failureReason};
  return {state:'degraded',failureReason,nextScheduledAt:new Date(next).toISOString(),players:{...base,state:'degraded',processedCount:0},lineup:{...base,state:'degraded',processedCount:0}};
 }
 const cacheKey='match-intelligence:v1:'+selected.league+':'+selected.providerId;
 await env.LIVE_CACHE.put(cacheKey,JSON.stringify(intelligence),{expirationTtl:14*86400});
 const playerStatistics=intelligence.coverage.playersWithStatistics;
 const lineupAvailable=intelligence.lineups.state==='available';
 attempts[key]={checkedAt:new Date(now).toISOString(),playerStatistics,lineupState:intelligence.lineups.state,playerAttempts:(prior.playerAttempts||0)+(isUpcoming?0:1),lineupAttempts:(prior.lineupAttempts||0)+(isUpcoming?1:0)};
 const next=now+15*60*1000;
 await storage.put('match-intelligence-schedule-v1',{attempts,nextAttemptAt:next,lastCheck:new Date(now).toISOString(),lastFailure:null,consecutiveFailures:0,lastMatch:{league:selected.league,eventId:String(selected.providerId),kickoff:selected.kickoff},lastSuccessfulProcessing:playerStatistics||lineupAvailable?new Date(now).toISOString():checkpoint.lastSuccessfulProcessing||null});
 const base={matchCount:1,matchesChecked:1,league:selected.league,source:'ESPN',eventId:String(selected.providerId),nextScheduledAt:new Date(next).toISOString()};
 return {
  data:intelligence,
  players:{...base,state:playerStatistics?'completed':'skipped',processedCount:playerStatistics,playersWithStatistics:playerStatistics,skipReason:playerStatistics?null:'Provider has no identity-verified player statistics for this match'},
  lineup:{...base,state:lineupAvailable?'completed':'skipped',processedCount:lineupAvailable?intelligence.lineups.evidence.length:0,lineupTeams:lineupAvailable?intelligence.lineups.evidence.length:0,skipReason:lineupAvailable?null:'No complete identity-verified starting lineups reported'}
 };
}
