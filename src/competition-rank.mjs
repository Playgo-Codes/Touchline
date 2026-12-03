export function competitionMetrics(snapshot){
 const teams=(snapshot?.teams||[]).filter(t=>t.rank!==null&&Number.isFinite(t.pointsEfficiency));
 const mean=teams.length?teams.reduce((s,t)=>s+t.pointsEfficiency,0)/teams.length:null;
 const spread=mean===null?null:Math.sqrt(teams.reduce((s,t)=>s+(t.pointsEfficiency-mean)**2,0)/teams.length);
 return {league:snapshot.league,eligibleTeams:teams.length,observedTeams:snapshot.teams?.length||0,pointsEfficiencySpread:teams.length>=10?spread:null,strengthRank:null,scope:'Available trailing-year records; spread is descriptive, not international strength'};
}
