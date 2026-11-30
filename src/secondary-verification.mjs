import {teamKey} from './multi-league.mjs';
export function corroborateResult(forecast,result,history){
 const unavailable=reason=>({state:'unavailable',reason});
 if(!result||!history||history.league!==forecast.league||!Array.isArray(history.matches)||!/^https:\/\/www\.football-data\.co\.uk\//.test(history.source||''))return unavailable('Secondary source unavailable');
 const day=forecast.kickoff.slice(0,10),h=teamKey(forecast.home),a=teamKey(forecast.away);
 if(!h||!a||h===a)return unavailable('Ambiguous team identity');
 const matches=history.matches.filter(m=>m.league===forecast.league&&m.date===day&&teamKey(m.home)===h&&teamKey(m.away)===a);
 if(matches.length!==1)return unavailable(matches.length?'Ambiguous secondary match':'No matching secondary result');
 const m=matches[0],score=[m.homeGoals,m.awayGoals];
 if(!score.every(n=>Number.isInteger(n)&&n>=0)||!Array.isArray(result.score)||result.score.length!==2)return unavailable('Invalid score');
 return {state:score.every((n,i)=>n===result.score[i])?'corroborated':'conflict',source:history.source,score,retrievedAt:history.retrievedAt,scope:'League, UTC calendar date, normalized home and away names; separate publisher, upstream independence unverified'};
}
