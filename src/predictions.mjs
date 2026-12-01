import {cafProbabilities} from './caf-model.mjs';
import {restEvidence} from './rest-evidence.mjs';
import {ensemble} from './ensemble.mjs';
import {evidenceScore} from './evidence-score.mjs';
import {h2hModel} from './h2h-model.mjs';
import {consensus} from './model-comparison.mjs';
import {challenger} from './challenger.mjs';
import {historicalLeagues,fetchHistorical} from './historical.mjs';
import {headToHead,verifyForecast} from './evidence.mjs';
import {estimateGoals,teamKey,identitySuggestions} from './multi-league.mjs';
import {probabilityForecast} from './probability.mjs';
export async function syncHistory(env,now=new Date()){
 const year=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0);
 const leagues=Object.keys(historicalLeagues);
 // One league per minute, independent of live-score synchronization.
 const league=leagues[Math.floor(now.getTime()/60000)%leagues.length],key='history:'+league+':'+year;
 const old=await env.LIVE_CACHE.get(key,'json');
 if(old&&now.getTime()-Date.parse(old.retrievedAt)<21600000)return;
 try {
 const data=await fetchHistorical(league,year,{now:now.getTime()});
 await env.LIVE_CACHE.put(key,JSON.stringify(data),{expirationTtl:604800});
 await env.LIVE_CACHE.put('history-status:'+league,JSON.stringify({league,season:year,state:'ready',checkedAt:now.toISOString(),matches:data.matches.length,source:data.source}),{expirationTtl:604800});
 console.log('Historical sync ready',league,data.matches.length);
 return {state:'completed',processedCount:data.matches.length};
 } catch(error){
 await env.LIVE_CACHE.put('history-status:'+league,JSON.stringify({league,season:year,state:'failed',checkedAt:now.toISOString(),error:String(error?.message||error).slice(0,200)}),{expirationTtl:604800});
 throw Error(league+': '+error.message);
 }
}
export function attachForecast(match,history,now=Date.now(),archive=null){
 if(match.status!=='upcoming')return match;
 const pending=reason=>({...match,analysisPending:true,predictionReason:reason});
 if(match.stale||!Number.isFinite(Date.parse(match.kickoff))||Date.parse(match.kickoff)<=now)return pending('Fixture not fresh or kickoff passed');
 if(!Object.hasOwn(historicalLeagues,match.league)&&match.league!=='Saudi Pro League')return pending('Historical competition not supported');
 if(!history||history.league!==match.league||!Array.isArray(history.matches))return pending('Historical cache unavailable');
 const age=now-Date.parse(history.retrievedAt);if(!Number.isFinite(age)||age<0||age>86400000)return pending('Historical cache expired');
 if(match.league==='Saudi Pro League'){const d=new Date(now),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);history={...history,matches:history.matches.filter(m=>Date.parse(m.date)>=Date.UTC(year,6,1))};if(history.matches.length<40)return pending('Saudi historical collection: insufficient current-season results');}
 const estimate=estimateGoals(history.matches,match.home,match.away,new Date(now).toISOString());if(!estimate){
 const rows=history.matches.filter(m=>Date.parse(m.date)<now&&m.date<new Date(now).toISOString().slice(0,10));
 const names=[...new Set(rows.flatMap(m=>[m.home,m.away]))];
 const h=names.filter(n=>teamKey(n)===teamKey(match.home)),a=names.filter(n=>teamKey(n)===teamKey(match.away));
 const homeSample=rows.filter(m=>m.home===h[0]).length,awaySample=rows.filter(m=>m.away===a[0]).length;
 return {...pending(rows.length<40?'Insufficient league history':h.length!==1||a.length!==1||h[0]===a[0]?'Team identity unresolved':Math.min(homeSample,awaySample)<4?'Insufficient venue history':'Historical model validation failed'),identityDiagnostics:{homeCandidates:h,awayCandidates:a,homeSample,awaySample,leagueMatches:rows.length,historicalTeams:names.sort(),homeSuggestions:identitySuggestions(match.home,names),awaySuggestions:identitySuggestions(match.away,names)}};
 }
 const p=probabilityForecast(match.home,match.away,estimate),r=p.recommendation,pct=x=>Math.round(x*100)+'%';
 const pick=r.team?r.team+(r.qualifies?' win':' · strongest team (below threshold)'):'No unique favorite';
 const outcomes=[['Winner',r.qualifies?r.team:'No qualified winner'],['Strongest team',r.team||'No unique favorite'],['Draw',pct(p.probs[1])],['Both teams to score',pct(p.btts)],['BTTS No',pct(1-p.btts)],['Total expected goals',(p.homeGoals+p.awayGoals).toFixed(2)],['Over 1.5 goals',pct(p.over15)],['Under 1.5 goals',pct(1-p.over15)],['Over 2.5 goals',pct(p.over25)],['Under 2.5 goals',pct(1-p.over25)],['Over 3.5 goals',pct(p.over35)],['Under 3.5 goals',pct(1-p.over35)],['Most probable exact score',p.exactScore]];
 const forecast={...match,...p,analysisPending:false,predictionReason:null,ai:false,pick,confidence:r.winProbability<0.5&&r.winProbability>=0.495?'<50%':pct(r.winProbability),goals:[p.homeGoals.toFixed(2),p.awayGoals.toFixed(2)],games:estimate.games,teamStrength:estimate.strength,outcomes,historySource:history.source,historyDate:history.retrievedAt};
 let shadow=null;try{shadow=challenger(history.matches,match.home,match.away,new Date(now).toISOString(),estimate)}catch{ /* Shadow failure must not suppress the champion. */ }
 const h2hRows=archive?.league===match.league&&Array.isArray(archive.matches)?[...history.matches,...archive.matches]:history.matches;
 let h2hShadow=null;try{h2hShadow=h2hModel(h2hRows,match.home,match.away,now,estimate)}catch{}
 const meetings=headToHead(h2hRows,match.home,match.away,now);
 const agreement=consensus(forecast,shadow);
 const confidenceGrade={grade:Math.min(...estimate.games)>=8&&agreement.state==='agreement'?'stronger-evidence':Math.min(...estimate.games)>=6?'moderate-evidence':'limited-evidence',scope:'Historical sample and model agreement, not calibrated probability of correctness',samples:estimate.games};
 if(match.league==='Saudi Pro League')return {...forecast,analysisPending:true,predictionReason:'Saudi experimental forecast awaiting competition-specific validation',verification:{passed:false},recommendation:{...r,qualifies:false},eligibleForRanking:false,mode:'shadow',pick:r.team?r.team+' · experimental estimate':'No unique favorite',outcomes:outcomes.map(([label,value])=>[label,label==='Winner'?'No validated winner':value])};
 const verification=verifyForecast(forecast,now);
 return {...forecast,restEvidence:{home:restEvidence(h2hRows,match.home,now,match.kickoff),away:restEvidence(h2hRows,match.away,now,match.kickoff)},ensembleShadow:ensemble(forecast,shadow,h2hShadow),h2hShadow,confidenceGrade,consensus:agreement,verification,evidenceScore:evidenceScore({verification,games:estimate.games,historyDate:history.retrievedAt,consensus:agreement,h2hCount:meetings.length},now),headToHead:meetings,evidenceAvailability:{headToHead:{count:meetings.length,usedInProbability:false},playerAvailability:{state:'unavailable',usedInProbability:false},calibration:{state:'observation-only',usedInProbability:false}},challenger:shadow};
}
export async function enrichForecasts(matches,env,now=Date.now()){
 if(!env?.LIVE_CACHE)return matches;
 const d=new Date(now),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);
 const leagues=[...new Set(matches.filter(m=>m.status==='upcoming'&&Object.hasOwn(historicalLeagues,m.league)).map(m=>m.league))];
 const histories=new Map(await Promise.all(leagues.map(async l=>[l,await env.LIVE_CACHE.get('history:'+l+':'+year,'json').catch(()=>null)])));
 const archives=new Map(await Promise.all(leagues.map(async l=>[l,await env.LIVE_CACHE.get('history:'+l+':'+(year-1),'json').catch(()=>null)])));
 if(matches.some(m=>m.status==='upcoming'&&m.league==='Saudi Pro League'))histories.set('Saudi Pro League',await env.LIVE_CACHE.get('expanded-history:Saudi Pro League','json').catch(()=>null));
 const cups=['CAF Champions League','CAF Confederation Cup','Africa Cup of Nations'];
 for(const l of cups)if(matches.some(m=>m.status==='upcoming'&&m.league===l))histories.set(l,await env.LIVE_CACHE.get('expanded-history:'+l,'json').catch(()=>null));
 return matches.map(m=>{try{if(cups.includes(m.league)&&m.status==='upcoming'){const shadow=cafProbabilities(m,histories.get(m.league),now);return {...m,analysisPending:true,predictionReason:shadow?'CAF experimental model awaiting validation':'CAF historical evidence insufficient',cafShadow:shadow};}return attachForecast(m,histories.get(m.league),now,archives.get(m.league))}catch(error){console.warn('Forecast calculation failed',m.league,String(m.providerId||''),String(error?.message||error).slice(0,150));return {...m,analysisPending:true,verification:{passed:false},predictionReason:'Forecast calculation failed'}}});
}

export async function historyHealth(env){return Promise.all(Object.keys(historicalLeagues).map(async league=>{const now=new Date(),year=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0);const [data,status]=await Promise.all([env.LIVE_CACHE.get('history:'+league+':'+year,'json'),env.LIVE_CACHE.get('history-status:'+league,'json')]);return {league,season:year,cached:!!data,matches:data?.matches?.length||0,retrievedAt:data?.retrievedAt||null,lastAttempt:status||null};}));}

export async function syncArchive(env,now=new Date()){
 const year=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0)-1;
 const leagues=Object.keys(historicalLeagues),league=leagues[Math.floor(now.getTime()/60000)%leagues.length];
 const key='history:'+league+':'+year;
 const old=await env.LIVE_CACHE.get(key,'json');
 if(old?.matches?.length&&now.getTime()-Date.parse(old.retrievedAt)<6*86400000)return;
 const data=await fetchHistorical(league,year,{now:now.getTime()});
 await env.LIVE_CACHE.put(key,JSON.stringify(data),{expirationTtl:604800});
 return {state:'completed',processedCount:data.matches.length};
}
