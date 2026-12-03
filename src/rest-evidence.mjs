import {teamKey} from './multi-league.mjs';
export function restEvidence(rows,team,now,kickoff){
 const end=Date.parse(kickoff);
 if(!Number.isFinite(end)||end<=now)return {state:'unavailable'};
 const dates=[...new Set(rows.filter(r=>teamKey(r.home)===teamKey(team)||teamKey(r.away)===teamKey(team)).map(r=>Date.parse(r.date)).filter(d=>Number.isFinite(d)&&d<now&&new Date(d).toISOString().slice(0,10)<new Date(now).toISOString().slice(0,10)))].sort((a,b)=>b-a);
 if(!dates.length)return {state:'unavailable'};
 return {state:'partial',lastLeagueMatch:new Date(dates[0]).toISOString().slice(0,10),calendarDaysSinceLastLeagueMatch:Math.floor((end-dates[0])/86400000),leagueMatchesLast14Days:dates.filter(d=>d>=now-14*86400000).length,scope:'Completed domestic league matches only; excludes cups and future intervening fixtures',usedInProbability:false};
}
