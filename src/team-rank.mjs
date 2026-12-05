export function rankTeams(rows,{minMatches=10}={}){
 const teams=new Map(),events=new Map(),conflicts=new Set();
 for(const r of rows||[]){
 if(!r?.league||!r.providerId||!r.homeProviderTeamId||!r.awayProviderTeamId||r.homeProviderTeamId===r.awayProviderTeamId||!r.provenance||!Number.isInteger(r.homeGoals)||!Number.isInteger(r.awayGoals)||r.homeGoals<0||r.awayGoals<0)continue;
 const key=JSON.stringify([r.league,r.providerId]),signature=JSON.stringify([r.homeProviderTeamId,r.awayProviderTeamId,r.homeGoals,r.awayGoals]);
 if(events.has(key)){if(events.get(key).signature!==signature)conflicts.add(key);continue;}
 events.set(key,{r,signature});
 }
 for(const [key,{r}] of events){
  if(conflicts.has(key))continue;
  const stamp=Date.parse(r.date)||0;
  for(const [id,name,gf,ga] of [[r.homeProviderTeamId,r.home,r.homeGoals,r.awayGoals],[r.awayProviderTeamId,r.away,r.awayGoals,r.homeGoals]]){
  const k=JSON.stringify([r.league,id]);const t=teams.get(k)||{id,name,league:r.league,played:0,wins:0,draws:0,losses:0,gf:0,ga:0,recent:[]};
  t.played++;t.gf+=gf;t.ga+=ga;if(gf>ga)t.wins++;else if(gf===ga)t.draws++;else t.losses++;t.recent.push({stamp,res:gf>ga?'W':gf===ga?'D':'L'});teams.set(k,t);
  }
 }
 const groups={};
 for(const t of teams.values()){t.winRate=t.wins/t.played;t.pointsEfficiency=(3*t.wins+t.draws)/(3*t.played);t.rank=null;t.form=t.recent.sort((a,b)=>b.stamp-a.stamp).slice(0,5).map(x=>x.res);delete t.recent;(groups[t.league]??=[]).push(t);}
 for(const group of Object.values(groups)){
 group.sort((a,b)=>b.pointsEfficiency-a.pointsEfficiency||b.winRate-a.winRate||(b.gf-b.ga)/b.played-(a.gf-a.ga)/a.played||String(a.id).localeCompare(String(b.id)));
 let rank=0;for(const t of group)if(t.played>=minMatches)t.rank=++rank;
 }
 return {method:'league-points-efficiency-v1',minMatches,conflicts:conflicts.size,groups};
}
