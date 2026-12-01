import {feedLeagues} from './live.mjs';
export function parseIntelligence(payload){
 const box=payload?.boxscore;
 const teams=Array.isArray(box?.teams)?box.teams:[];
 const rosters=Array.isArray(payload?.rosters)?payload.rosters:[];
 const lineups=rosters.flatMap(r=>{
 const players=(Array.isArray(r.roster)?r.roster:[]).filter(p=>p.athlete?.displayName&&typeof p.starter==='boolean').map(p=>({name:p.athlete.displayName,playerId:p.athlete.id!=null?String(p.athlete.id):null,starter:p.starter,position:p.position?.abbreviation||null,statistics:Array.isArray(p.stats)?p.stats.filter(s=>typeof s.name==='string'&&s.displayValue!=null).map(s=>({name:s.name,value:String(s.displayValue)})):[]}));
 return players.length?[{team:r.team?.displayName||null,teamId:r.team?.id!=null?String(r.team.id):null,players,formation:typeof r.formation==='string'?r.formation:null}]:[];
 });
 const statistics=teams.flatMap(t=>Array.isArray(t.statistics)&&t.statistics.length?[{team:t.team?.displayName||null,statistics:t.statistics.filter(s=>typeof s.name==='string'&&s.displayValue!=null).map(s=>({name:s.name,value:String(s.displayValue)}))}]:[]);
 const formations=lineups.filter(t=>t.team&&t.formation).map(t=>({team:t.team,formation:t.formation}));
 const lineupEvidence=lineups.map(t=>{const starters=t.players.filter(p=>p.starter);const ids=starters.map(p=>p.playerId);return {team:t.team,teamId:t.teamId,starterCount:starters.length,state:starters.length===11&&ids.every(Boolean)&&new Set(ids).size===11?'provider-reported':'incomplete',confirmation:'not-independently-confirmed'};});
 const playerStatistics=lineups.flatMap(t=>t.players).filter(p=>p.statistics.length).length;
 const coverage={rosterTeams:new Set(lineups.map(t=>t.team).filter(Boolean)).size,playersWithStatistics:playerStatistics,playerStatisticsState:playerStatistics?'partial':'unavailable',formationTeams:new Set(formations.map(t=>t.team)).size,teamStatisticsTeams:new Set(statistics.map(t=>t.team).filter(Boolean)).size,injuryState:'unavailable',suspensionState:'unavailable',usedInProbability:false};
 const events=(Array.isArray(payload?.keyEvents)?payload.keyEvents:[]).flatMap(e=>{const description=typeof e.text==='string'?e.text:typeof e.shortText==='string'?e.shortText:null;const type=e.type?.text; if(!description||typeof type!=='string')return [];return [{type,description,clock:typeof e.clock?.displayValue==='string'?e.clock.displayValue:null,team:e.team?.displayName||null}];}).slice(0,200);
 return {events:{state:events.length?'available':'unavailable',items:events},coverage,players:{state:lineups.length?'available':'unavailable',teams:lineups},lineups:{evidence:lineupEvidence,state:lineups.filter(t=>t.team&&new Set(t.players.filter(p=>p.starter).map(p=>p.name)).size===11).length===2&&new Set(lineups.map(t=>t.team)).size===2?'available':lineups.length?'partial':'unavailable',teams:lineups},injuries:{state:'unavailable',reason:'No validated injury feed configured'},tactical:{state:statistics.length||lineups.some(t=>t.formation)?'available':'unavailable',statistics,formations:lineups.filter(t=>t.formation).map(t=>({team:t.team,formation:t.formation}))}};
}
export async function fetchIntelligence(league,eventId,fetcher=fetch){
 const id=feedLeagues.find(([name])=>name===league)?.[1];
 if(!id||!/^\d{1,20}$/.test(eventId))throw Error('Invalid match identity');
 const url='https://site.api.espn.com/apis/site/v2/sports/soccer/'+id+'/summary?event='+eventId;
 const r=await fetcher(url,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});
 if(!r.ok)throw Error('Match intelligence HTTP '+r.status);
 const payload=await r.json();
 if(String(payload?.header?.id||payload?.header?.competitions?.[0]?.id||'')!==eventId)throw Error('Match identity not verified');
 return {league,eventId,source:url,checkedAt:new Date().toISOString(),...parseIntelligence(payload)};
}
