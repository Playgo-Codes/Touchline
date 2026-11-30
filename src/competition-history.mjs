import {parseLive,feedLeagues} from './live.mjs';
export const expandedHistory=Object.freeze(['Saudi Pro League','CAF Champions League','CAF Confederation Cup','Africa Cup of Nations']);
export function historicalScoreboardURL(league,start,end){
 if(!expandedHistory.includes(league))throw Error('Unsupported competition');
 const id=feedLeagues.find(([name])=>name===league)?.[1];
 if(!id||!/^\d{8}$/.test(start)||!/^\d{8}$/.test(end)||start>end)throw Error('Invalid historical window');
 return 'https://site.api.espn.com/apis/site/v2/sports/soccer/'+id+'/scoreboard?dates='+start+'-'+end+'&limit=500';
}
export function parseCompetitionHistory(payload,league,now=Date.now()){
 if(!expandedHistory.includes(league))throw Error('Unsupported competition');
 const rows=new Map();
 for(const m of parseLive(payload,league)){
 if(m.status!=='finished'||!m.regulationFinal||!m.providerId||Date.parse(m.kickoff)>=now||!Array.isArray(m.score)||m.score.some(n=>!Number.isInteger(n)||n<0||n>30)||m.home===m.away)continue;
 const row={league,providerId:m.providerId,date:m.kickoff.slice(0,10),home:m.home,away:m.away,homeGoals:m.score[0],awayGoals:m.score[1]};
 if(rows.has(m.providerId)&&JSON.stringify(rows.get(m.providerId))!==JSON.stringify(row))throw Error('Conflicting historical result');
 rows.set(m.providerId,row);
 }
 return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export async function fetchCompetitionHistory(league,start,end,{fetcher=fetch,now=Date.now()}={}){
 const source=historicalScoreboardURL(league,start,end);
 const response=await fetcher(source,{signal:AbortSignal.timeout(6500)});
 if(!response.ok)throw Error('Historical scoreboard HTTP '+response.status);
 const matches=parseCompetitionHistory(await response.json(),league,now);
 return {league,source,retrievedAt:new Date(now).toISOString(),matches,state:matches.length?'collected':'empty',modelEnabled:false};
}
