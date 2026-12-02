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
import {resolveHistoricalTeam,teamProviders} from './team-identity.mjs';
import {cupCompetitions,cupShadow} from './cup-model.mjs';
import {probabilityForecast} from './probability.mjs';
import {marketForecast} from './ledger.mjs';
import {recordHistoryRevision} from './history-revision.mjs';
import {crossLeagueForecast} from './cross-league-model.mjs';
const historyFreshness=(stamp,now,expectedIntervalSeconds)=>{
 const age=now.getTime()-Date.parse(stamp||'');
 return {state:Number.isFinite(age)&&age>=0?age<=expectedIntervalSeconds*1000?'healthy':'stale':'unavailable',ageSeconds:Number.isFinite(age)&&age>=0?Math.floor(age/1000):null,expectedIntervalSeconds};
};
export async function syncHistory(env,now=new Date()){
 const year=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0);
 const leagues=Object.keys(historicalLeagues);
 // Scan cached metadata, but fetch at most one due league per minute.
 const candidates=await Promise.all(leagues.map(async league=>{
 const key='history:'+league+':'+year,statusKey='history-status:'+league;
 const [priorStatus,old]=await Promise.all([env.LIVE_CACHE.get(statusKey,'json'),env.LIVE_CACHE.get(key,'json')]);
 return {league,key,statusKey,priorStatus,old};
 }));
 const selected=selectHistoryRefresh(candidates,now.getTime());
 if(!selected)return {state:'cached',skipReason:'history-cache-fresh-or-provider-backoff'};
 const {league,key,statusKey,priorStatus,old}=selected;
 try {
 const data=await fetchHistorical(league,year,{now:now.getTime()});
 await env.LIVE_CACHE.put(key,JSON.stringify(data),{expirationTtl:604800});
 await recordHistoryRevision(env,league,String(year),data.retrievedAt);
 await env.LIVE_CACHE.put(statusKey,JSON.stringify({league,season:year,state:'ready',checkedAt:now.toISOString(),lastCheck:now.toISOString(),lastSuccessfulCheck:now.toISOString(),lastSuccessfulProcessing:now.toISOString(),processedRecords:data.matches.length,matches:data.matches.length,source:data.source,failureReason:null,retryAt:null,consecutiveFailures:0,recoveryState:priorStatus?.consecutiveFailures?'recovered':null}),{expirationTtl:604800});
 console.log('Historical sync ready',league,data.matches.length);
 return {state:'completed',processedCount:data.matches.length,league};
 } catch(error){
 const failureReason=String(error?.message||error).slice(0,200),consecutiveFailures=(priorStatus?.consecutiveFailures||0)+1,retryAt=new Date(now.getTime()+Math.min(24*3600000,30*60000*2**Math.min(consecutiveFailures-1,5))).toISOString();
 await env.LIVE_CACHE.put(statusKey,JSON.stringify({...priorStatus,league,season:year,state:'failed',checkedAt:now.toISOString(),lastCheck:now.toISOString(),lastSuccessfulProcessing:priorStatus?.lastSuccessfulProcessing||old?.retrievedAt||null,processedRecords:0,error:failureReason,failureReason,consecutiveFailures,retryAt,nextScheduledAt:retryAt,recoveryState:'retry-scheduled'}),{expirationTtl:604800});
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
 const fixtureProvider=String(match.provider||'ESPN').toLowerCase()==='espn'?teamProviders.espn:teamProviders.footballData;
 const estimate=estimateGoals(history.matches,match.home,match.away,new Date(now).toISOString(),{fixtureProvider,homeProviderTeamId:match.homeProviderTeamId,awayProviderTeamId:match.awayProviderTeamId});if(!estimate){
 const rows=history.matches.filter(m=>Date.parse(m.date)<now&&m.date<new Date(now).toISOString().slice(0,10));
 const names=[...new Set(rows.flatMap(m=>[m.home,m.away]))];
 const h=resolveHistoricalTeam(match.league,fixtureProvider,match.home,names,match.homeProviderTeamId),a=resolveHistoricalTeam(match.league,fixtureProvider,match.away,names,match.awayProviderTeamId);
 const homeSample=rows.filter(m=>m.home===h.name).length,awaySample=rows.filter(m=>m.away===a.name).length;
 const identityFailed=['unresolved','ambiguous'].includes(h.status)||['unresolved','ambiguous'].includes(a.status)||(h.name&&a.name&&h.name===a.name);
 const reason=rows.length<40?'Insufficient league history':identityFailed?'Team identity unresolved':h.status==='known-no-history'||a.status==='known-no-history'?'Insufficient team history':Math.min(homeSample,awaySample)<4?'Insufficient venue history':'Historical model validation failed';
 return {...pending(reason),identityDiagnostics:{homeCandidates:h.candidates,awayCandidates:a.candidates,homeIdentity:h.status,awayIdentity:a.status,homeCanonicalId:h.id,awayCanonicalId:a.id,homeSample,awaySample,leagueMatches:rows.length,historicalTeams:names.sort(),homeSuggestions:identitySuggestions(match.home,names),awaySuggestions:identitySuggestions(match.away,names)}};
 }
 const p=probabilityForecast(match.home,match.away,estimate),r=p.recommendation,pctNum=x=>Math.round(x*100),pct=x=>pctNum(x)+'%',pctComp=x=>(100-pctNum(x))+'%';
 const pick=(r.team?r.team+(r.qualifies?' win':' · strongest team (below threshold)'):'No unique favorite')+(r.drawMostLikely?' · draw most likely':'');
 const outcomes=[['Winner',r.qualifies?r.team:'No qualified winner'],['Strongest team',r.team||'No unique favorite'],['Draw',pct(p.probs[1])],['Both teams to score',pct(p.btts)],['BTTS No',pctComp(p.btts)],['Total expected goals',(p.homeGoals+p.awayGoals).toFixed(2)],['Over 1.5 goals',pct(p.over15)],['Under 1.5 goals',pctComp(p.over15)],['Over 2.5 goals',pct(p.over25)],['Under 2.5 goals',pctComp(p.over25)],['Over 3.5 goals',pct(p.over35)],['Under 3.5 goals',pctComp(p.over35)],['Most probable exact score',p.exactScore]];
 const forecast={...match,...p,analysisPending:false,predictionReason:null,ai:false,pick,confidence:r.winProbability<0.5&&r.winProbability>=0.495?'<50%':pct(r.winProbability),goals:[p.homeGoals.toFixed(2),p.awayGoals.toFixed(2)],games:estimate.games,teamStrength:estimate.strength,outcomes,historySource:history.source,historyDate:history.retrievedAt};
 let shadow=null;try{shadow=challenger(history.matches,match.home,match.away,new Date(now).toISOString(),estimate)}catch{ /* Shadow failure must not suppress the champion. */ }
 const h2hRows=archive?.league===match.league&&Array.isArray(archive.matches)?[...history.matches,...archive.matches]:history.matches;
 let h2hShadow=null;try{h2hShadow=h2hModel(h2hRows,match.home,match.away,now,estimate)}catch{}
 const meetings=headToHead(h2hRows,match.home,match.away,now);
 const agreement=consensus(forecast,shadow);
 const confidenceGrade={grade:Math.min(...estimate.games)>=8&&agreement.state==='agreement'?'stronger-evidence':Math.min(...estimate.games)>=6?'moderate-evidence':'limited-evidence',scope:'Historical sample and model agreement, not calibrated probability of correctness',samples:estimate.games};
 if(match.league==='Saudi Pro League')return {...forecast,analysisPending:true,predictionReason:'Saudi experimental forecast awaiting competition-specific validation',verification:{passed:false},recommendation:{...r,qualifies:false},eligibleForRanking:false,mode:'shadow',pick:r.team?r.team+' · experimental estimate':'No unique favorite',outcomes:outcomes.map(([label,value])=>[label,label==='Winner'?'No validated winner':value])};
 const verification=verifyForecast(forecast,now);
 const markets=marketForecast({...forecast,verification,games:estimate.games});
 const status=(market,side)=>market?.qualified&&market.pick===side?' · qualified':' · unqualified';
 const qualifiedOutcomes=outcomes.map(([label,value])=>label==='Both teams to score'?[label,value+status(markets.btts,true)]:label==='BTTS No'?[label,value+status(markets.btts,false)]:label==='Over 2.5 goals'?[label,value+status(markets.over25,true)]:label==='Under 2.5 goals'?[label,value+status(markets.over25,false)]:[label,value]);
 return {...forecast,markets,outcomes:qualifiedOutcomes,restEvidence:{home:restEvidence(h2hRows,match.home,now,match.kickoff),away:restEvidence(h2hRows,match.away,now,match.kickoff)},ensembleShadow:ensemble(forecast,shadow,h2hShadow),h2hShadow,confidenceGrade,consensus:agreement,verification,evidenceScore:evidenceScore({verification,games:estimate.games,historyDate:history.retrievedAt,consensus:agreement,h2hCount:meetings.length},now),headToHead:meetings,evidenceAvailability:{headToHead:{count:meetings.length,usedInProbability:false},playerAvailability:{state:'unavailable',usedInProbability:false},calibration:{state:'observation-only',usedInProbability:false}},challenger:shadow};
}
export async function enrichForecasts(matches,env,now=Date.now()){
 if(!env?.LIVE_CACHE)return matches;
 const d=new Date(now),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);
 const leagues=[...new Set(matches.filter(m=>m.status==='upcoming'&&Object.hasOwn(historicalLeagues,m.league)).map(m=>m.league))];
 const histories=new Map(await Promise.all(leagues.map(async l=>[l,await env.LIVE_CACHE.get('history:'+l+':'+year,'json').catch(()=>null)])));
 const archives=new Map(await Promise.all(leagues.map(async l=>[l,await env.LIVE_CACHE.get('history:'+l+':'+(year-1),'json').catch(()=>null)])));
 if(matches.some(m=>m.status==='upcoming'&&m.league==='Saudi Pro League'))histories.set('Saudi Pro League',await env.LIVE_CACHE.get('expanded-history:Saudi Pro League','json').catch(()=>null));
 const cafLeagues=['CAF Champions League','CAF Confederation Cup','Africa Cup of Nations'];
 for(const league of [...cafLeagues,...cupCompetitions])if(matches.some(m=>m.status==='upcoming'&&m.league===league))histories.set(league,await env.LIVE_CACHE.get('expanded-history:'+league,'json').catch(()=>null));
 const allHistory=[...histories.values()].filter(h=>h&&Array.isArray(h.matches)).flatMap(h=>h.matches);
 return matches.map(m=>{try{if(cafLeagues.includes(m.league)&&m.status==='upcoming'){const shadow=cafProbabilities(m,histories.get(m.league),now);const clShadow=crossLeagueForecast(allHistory,m.home,m.away,now);return {...m,analysisPending:true,verification:{passed:false},eligibleForRanking:false,predictionReason:shadow?'CAF experimental model awaiting validation':clShadow?'Cross-league Elo shadow awaiting validation':'CAF historical evidence insufficient',cafShadow:shadow,crossLeagueShadow:clShadow};}if(cupCompetitions.includes(m.league)&&m.status==='upcoming'){const shadow=cupShadow(m,histories.get(m.league),now);const clShadow=crossLeagueForecast(allHistory,m.home,m.away,now);return {...m,analysisPending:true,verification:{passed:false},eligibleForRanking:false,predictionReason:shadow?'European competition shadow awaiting independent validation':clShadow?'Cross-league Elo shadow awaiting validation':'Competition format or historical evidence insufficient',competitionShadow:shadow,crossLeagueShadow:clShadow};}return attachForecast(m,histories.get(m.league),now,archives.get(m.league))}catch(error){console.warn('Forecast calculation failed',m.league,String(m.providerId||''),String(error?.message||error).slice(0,150));return {...m,analysisPending:true,verification:{passed:false},predictionReason:'Forecast calculation failed'}}});
}

export async function historyHealth(env,now=new Date()){
 const year=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0);
 return Promise.all(Object.keys(historicalLeagues).map(async league=>{
  const [data,status,archive,archiveStatus]=await Promise.all([env.LIVE_CACHE.get('history:'+league+':'+year,'json'),env.LIVE_CACHE.get('history-status:'+league,'json'),env.LIVE_CACHE.get('history:'+league+':'+(year-1),'json'),env.LIVE_CACHE.get('archive-status:'+league,'json')]);
  return {league,source:'football-data.co.uk',season:year,cached:!!data,matches:data?.matches?.length||0,retrievedAt:data?.retrievedAt||null,lastAttempt:status||null,freshness:historyFreshness(status?.lastSuccessfulProcessing||data?.retrievedAt,now,7*3600),previousSeason:year-1,previousSeasonMatches:archive?.matches?.length||0,previousSeasonRetrievedAt:archive?.retrievedAt||null,archiveStatus:archiveStatus||null,archiveFreshness:historyFreshness(archiveStatus?.lastSuccessfulProcessing||archive?.retrievedAt,now,7*86400)};
 }));
}

export async function syncArchive(env,now=new Date()){
 const year=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0)-1;
 const leagues=Object.keys(historicalLeagues),league=leagues[Math.floor(now.getTime()/60000)%leagues.length];
 const key='history:'+league+':'+year;
 const statusKey='archive-status:'+league,priorStatus=await env.LIVE_CACHE.get(statusKey,'json'),old=await env.LIVE_CACHE.get(key,'json');
 if(old?.matches?.length&&now.getTime()-Date.parse(old.retrievedAt)<6*86400000)return {state:'cached',skipReason:'archive-cache-fresh'};
 if(Number.isFinite(Date.parse(priorStatus?.retryAt))&&Date.parse(priorStatus.retryAt)>now.getTime())return {state:'waiting',skipReason:'provider-backoff',nextScheduledAt:priorStatus.retryAt};
 try{
  const data=await fetchHistorical(league,year,{now:now.getTime()});
  await env.LIVE_CACHE.put(key,JSON.stringify(data),{expirationTtl:604800});
  await recordHistoryRevision(env,league,String(year),data.retrievedAt);
  await env.LIVE_CACHE.put(statusKey,JSON.stringify({league,season:year,state:'ready',checkedAt:now.toISOString(),lastCheck:now.toISOString(),lastSuccessfulCheck:now.toISOString(),lastSuccessfulProcessing:now.toISOString(),processedRecords:data.matches.length,matches:data.matches.length,source:data.source,failureReason:null,retryAt:null,consecutiveFailures:0,recoveryState:priorStatus?.consecutiveFailures?'recovered':null}),{expirationTtl:604800});
  return {state:'completed',processedCount:data.matches.length};
 }catch(error){
  const failureReason=String(error?.message||error).slice(0,200),consecutiveFailures=(priorStatus?.consecutiveFailures||0)+1,retryAt=new Date(now.getTime()+Math.min(24*3600000,30*60000*2**Math.min(consecutiveFailures-1,5))).toISOString();
  await env.LIVE_CACHE.put(statusKey,JSON.stringify({...priorStatus,league,season:year,state:'failed',checkedAt:now.toISOString(),lastCheck:now.toISOString(),lastSuccessfulProcessing:priorStatus?.lastSuccessfulProcessing||old?.retrievedAt||null,processedRecords:0,error:failureReason,failureReason,consecutiveFailures,retryAt,nextScheduledAt:retryAt,recoveryState:'retry-scheduled'}),{expirationTtl:604800});
  throw Error(league+': '+failureReason);
 }
}

export function selectHistoryRefresh(candidates,now){
 const age=c=>{const t=Date.parse(c.old?.retrievedAt);return Number.isFinite(t)&&t<=now?now-t:Infinity;};
 return candidates.filter(c=>!(Date.parse(c.priorStatus?.retryAt)>now)&&age(c)>=21600000).sort((a,b)=>age(a)===age(b)?a.league.localeCompare(b.league):age(a)>age(b)?-1:1)[0]||null;
}
