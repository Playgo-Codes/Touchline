import {teamStatistics} from './historical.mjs';
import {resolveHistoricalTeam,teamIdentityKey,teamProviders} from './team-identity.mjs';
export function teamKey(name){return teamIdentityKey(name)}
// Suggestions are diagnostic only: never use these to resolve a forecast automatically.
export function identitySuggestions(name,names){
 const key=teamKey(name);if(!key)return [];
 const distance=(a,b)=>{let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+Number(a[i-1]!==b[j-1]));row=next}return row[b.length]};
 return [...new Set(names)].filter(n=>typeof n==='string'&&n.length<=120).map(n=>{const k=teamKey(n);return {name:n,distance:distance(key,k),similarity:1-distance(key,k)/Math.max(key.length,k.length,1)}}).filter(n=>n.similarity>=.45).sort((a,b)=>b.similarity-a.similarity||a.name.localeCompare(b.name)).slice(0,5);
}
export function estimateGoals(matches,home,away,cutoff,{fixtureProvider=teamProviders.footballData,homeProviderTeamId=null,awayProviderTeamId=null}={}){
 const limit=Date.parse(cutoff);if(!Number.isFinite(limit))throw Error('Invalid cutoff');
 const rows=matches.filter(m=>Date.parse(m.date)<limit&&m.date<new Date(limit).toISOString().slice(0,10));
 if(rows.length<40||new Set(rows.map(m=>m.league)).size!==1)return null;
 const stats=teamStatistics(rows),league=rows[0].league,names=Object.keys(stats);
 const h=resolveHistoricalTeam(league,fixtureProvider,home,names,homeProviderTeamId).name,a=resolveHistoricalTeam(league,fixtureProvider,away,names,awayProviderTeamId).name;if(!h||!a||h===a)return null;
 const hs=stats[h].home,as=stats[a].away;if(Math.min(hs.played,as.played)<4)return null;
 const hg=rows.reduce((s,m)=>s+m.homeGoals,0)/rows.length,ag=rows.reduce((s,m)=>s+m.awayGoals,0)/rows.length;if(hg<=0||ag<=0)return null;
 const smooth=(sum,n,mean)=>(sum+5*mean)/(n+5);
 const recent=(name,mean)=>{const games=rows.filter(m=>m.home===name||m.away===name).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);return smooth(games.reduce((s,m)=>s+(m.home===name?m.homeGoals:m.awayGoals),0),games.length,mean)/mean};
 const mean=(hg+ag)/2;
 return {strength:{homeAttack:smooth(hs.scored,hs.played,hg)/hg,homeDefensiveConcession:smooth(hs.conceded,hs.played,ag)/ag,awayAttack:smooth(as.scored,as.played,ag)/ag,awayDefensiveConcession:smooth(as.conceded,as.played,hg)/hg,leagueHomeGoals:hg,leagueAwayGoals:ag},homeGoals:hg*(smooth(hs.scored,hs.played,hg)/hg)*(smooth(as.conceded,as.played,hg)/hg)*(0.8+0.2*recent(h,mean)),awayGoals:ag*(smooth(as.scored,as.played,ag)/ag)*(smooth(hs.conceded,hs.played,ag)/ag)*(0.8+0.2*recent(a,mean)),games:[hs.played,as.played],leagueMatches:rows.length,model:'venue-poisson-v1',cutoff};
}
