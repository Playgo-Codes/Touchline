import {canonicalTeamId} from './team-identity.mjs';
import {feedLeagues} from './live.mjs';

export function globalTeamStandings(snapshots,games,now=Date.now()){
 const date=new Date(now),year=date.getUTCFullYear()-(date.getUTCMonth()<6?1:0);
 const start=Date.UTC(year,6,1),teams=new Map(),identities=new Map(),competitions=new Set();
 for(const game of games){
  if(game.provider!=='ESPN')continue;
  for(const [name,id] of [[game.home,game.homeProviderTeamId],[game.away,game.awayProviderTeamId]]){
   if(!name||!id)continue;
   const key=canonicalTeamId(game.league,'espn',name,id);
   if(!identities.has(key))identities.set(key,new Set());
   identities.get(key).add(String(id));
  }
 }
 for(const snapshot of snapshots){
  if(Date.parse(snapshot?.from)!==start||!Array.isArray(snapshot.teams)||!snapshot.teams.length||competitions.has(snapshot.league))continue;
  competitions.add(snapshot.league);
  for(const row of snapshot.teams){
   const key=canonicalTeamId(snapshot.league,'football-data.co.uk',row.name);
   const ids=identities.get(key);
   const id=String(row.id).startsWith('football-data:')?(ids?.size===1?[...ids][0]:key):String(row.id);
   const team=teams.get(id)||{id,name:row.name,competitions:[],played:0,wins:0,draws:0,losses:0,gf:0,ga:0};
   for(const field of ['played','wins','draws','losses','gf','ga'])team[field]+=row[field];
   team.competitions.push(snapshot.league);teams.set(id,team);
  }
 }
 const rows=[...teams.values()].filter(t=>t.played>0);
 for(const t of rows)t.pointsPerGame=(3*t.wins+t.draws)/t.played;
 rows.sort((a,b)=>Number(b.played>=10)-Number(a.played>=10)||b.pointsPerGame-a.pointsPerGame||b.wins/b.played-a.wins/a.played||(b.gf-b.ga)/b.played-(a.gf-a.ga)/a.played||a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
 rows.forEach((t,i)=>{t.rank=t.played>=10?i+1:null});
 return {season:year+'/'+String(year+1).slice(-2),covered:competitions.size,tracked:feedLeagues.length,minMatches:10,teams:rows};
}

export async function readGlobalTeams(storage){
 const keys=feedLeagues.map(([league])=>'rank-snapshot:'+league);
 const [snapshots,feed]=await Promise.all([storage.get(keys),storage.get('scoreboard-v1')]);
 return Response.json(globalTeamStandings([...snapshots.values()],feed?.games||[]),{headers:{'Cache-Control':'public, max-age=300'}});
}
