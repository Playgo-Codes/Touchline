import {historicalLeagues,fetchHistorical} from './historical.mjs';
import {estimateGoals} from './multi-league.mjs';
import {probabilityForecast} from './probability.mjs';
export async function syncHistory(env,now=new Date()){
 const year=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0);
 const leagues=Object.keys(historicalLeagues);
 // One league per minute, independent of live-score synchronization.
 const league=leagues[Math.floor(now.getTime()/60000)%leagues.length],key='history:'+league+':'+year;
 const old=await env.LIVE_CACHE.get(key,'json');
 if(old&&now.getTime()-Date.parse(old.retrievedAt)<21600000)return;
 const data=await fetchHistorical(league,year,{now:now.getTime()});
 await env.LIVE_CACHE.put(key,JSON.stringify(data),{expirationTtl:604800});
}
export function attachForecast(match,history,now=Date.now()){
 if(match.status!=='upcoming'||match.stale||Date.parse(match.kickoff)<=now||!history||history.league!==match.league||!Array.isArray(history.matches))return match;
 const age=now-Date.parse(history.retrievedAt);if(!Number.isFinite(age)||age<0||age>86400000)return match;
 const estimate=estimateGoals(history.matches,match.home,match.away,new Date(now).toISOString());if(!estimate)return match;
 const p=probabilityForecast(match.home,match.away,estimate),r=p.recommendation,pct=x=>Math.round(x*100)+'%';
 const pick=r.team?r.team+(r.qualifies?' win':' · strongest team (below threshold)'):'No unique favorite';
 const outcomes=[['Winner',r.qualifies?r.team:'No qualified winner'],['Strongest team',r.team||'No unique favorite'],['Draw',pct(p.probs[1])],['Both teams to score',pct(p.btts)],['BTTS No',pct(1-p.btts)],['Total expected goals',(p.homeGoals+p.awayGoals).toFixed(2)],['Over 1.5 goals',pct(p.over15)],['Under 1.5 goals',pct(1-p.over15)],['Over 2.5 goals',pct(p.over25)],['Under 2.5 goals',pct(1-p.over25)],['Over 3.5 goals',pct(p.over35)],['Under 3.5 goals',pct(1-p.over35)],['Most probable exact score',p.exactScore]];
 return {...match,...p,analysisPending:false,ai:false,pick,confidence:pct(r.winProbability),goals:[p.homeGoals.toFixed(2),p.awayGoals.toFixed(2)],games:estimate.games,outcomes,historySource:history.source,historyDate:history.retrievedAt};
}
export async function enrichForecasts(matches,env,now=Date.now()){
 if(!env?.LIVE_CACHE)return matches;
 const d=new Date(now),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);
 const leagues=[...new Set(matches.filter(m=>m.status==='upcoming'&&Object.hasOwn(historicalLeagues,m.league)).map(m=>m.league))];
 const histories=new Map(await Promise.all(leagues.map(async l=>[l,await env.LIVE_CACHE.get('history:'+l+':'+year,'json').catch(()=>null)])));
 return matches.map(m=>{try{return attachForecast(m,histories.get(m.league),now)}catch{return m}});
}
