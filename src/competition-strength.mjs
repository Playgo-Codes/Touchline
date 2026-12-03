// Domestic membership must be established independently for the match season.
export function competitionStrength(matches,{minMatches=20,minOpponents=3}={}){
 const unique=new Map(),conflicts=new Set();
 for(const m of matches){
 if(!m?.id||!m.season||!m.homeLeague||!m.awayLeague||m.homeLeague===m.awayLeague||m.verifiedMembership!==true||m.verifiedResult!==true||![m.homeGoals,m.awayGoals].every(x=>Number.isInteger(x)&&x>=0))continue;
 const key=JSON.stringify([m.season,m.id]),signature=JSON.stringify([m.homeLeague,m.awayLeague,m.homeGoals,m.awayGoals]);
 if(unique.has(key)&&unique.get(key).signature!==signature)conflicts.add(key);else unique.set(key,{m,signature});
 }
 const seasons=new Map();
 for(const [key,{m}] of unique){if(conflicts.has(key))continue;
 if(!seasons.has(m.season))seasons.set(m.season,new Map());const leagues=seasons.get(m.season);
 for(const [league,opponent,gf,ga] of [[m.homeLeague,m.awayLeague,m.homeGoals,m.awayGoals],[m.awayLeague,m.homeLeague,m.awayGoals,m.homeGoals]]){
 const t=leagues.get(league)||{league,played:0,points:0,opponents:new Set()};
 t.played++;t.points+=gf>ga?3:gf===ga?1:0;t.opponents.add(opponent);leagues.set(league,t);
 }}
 return {method:'experimental-cross-league-results-v1',minMatches,minOpponents,groups:[...seasons].map(([season,leagues])=>({season,rows:[...leagues.values()].map(t=>({league:t.league,played:t.played,opponents:t.opponents.size,score:t.points/(3*t.played),strengthRank:null})).sort((a,b)=>b.score-a.score||a.league.localeCompare(b.league)).map((t,i,all)=>({...t,strengthRank:t.played>=minMatches&&t.opponents>=minOpponents?1+all.slice(0,i).filter(x=>x.played>=minMatches&&x.opponents>=minOpponents&&x.score>t.score).length:null}))})),scope:'Experimental cross-league results only; opponent mix and venue not adjusted; not a calibrated global strength rating'};
}
