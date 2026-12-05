import {cafProbabilities} from './caf-model.mjs';
import {restEvidence} from './rest-evidence.mjs';
import {ensemble} from './ensemble.mjs';
import {evidenceScore} from './evidence-score.mjs';
import {h2hModel} from './h2h-model.mjs';
import {consensus} from './model-comparison.mjs';
import {challenger} from './challenger.mjs';
import {historicalLeagues,fetchHistorical} from './historical.mjs';
import {headToHead,verifyForecast,HISTORY_FRESHNESS_MS} from './evidence.mjs';
import {estimateGoals,teamKey,identitySuggestions} from './multi-league.mjs';
import {resolveHistoricalTeam,teamProviders} from './team-identity.mjs';
import {cupCompetitions,cupShadow} from './cup-model.mjs';
import {probabilityForecast} from './probability.mjs';
import {marketForecast} from './ledger.mjs';
import {recordHistoryRevision} from './history-revision.mjs';
import {crossLeagueForecast} from './cross-league-model.mjs';
import {ensembleForecast} from './ensemble-champion.mjs';
import {recommendPick} from './recommendation-engine.mjs';
import {StrengthBook} from './strength-champion.mjs';
import {forecastStatus,recommendationsEligible,POOL_COMPETITIONS} from './forecast-policy.mjs';
const historyFreshness=(stamp,now,expectedIntervalSeconds)=>{
 const age=now.getTime()-Date.parse(stamp||'');
 return {state:Number.isFinite(age)&&age>=0?age<=expectedIntervalSeconds*1000?'healthy':'stale':'unavailable',ageSeconds:Number.isFinite(age)&&age>=0?Math.floor(age/1000):null,expectedIntervalSeconds};
};
export async function syncHistory(env,now=new Date()){
 const year=now.getUTCFullYear()-(now.getUTCMonth()<6?1:0);
 const leagues=Object.keys(historicalLeagues);
 // Scan cached metadata. Under cold-start (many empty caches) hydrate several leagues in parallel.
 const candidates=await Promise.all(leagues.map(async league=>{
 const key='history:'+league+':'+year,statusKey='history-status:'+league;
 const [priorStatus,old]=await Promise.all([env.LIVE_CACHE.get(statusKey,'json'),env.LIVE_CACHE.get(key,'json')]);
 return {league,key,statusKey,priorStatus,old};
 }));
 const selected=selectHistoryRefresh(candidates,now.getTime());
 if(!selected||!selected.length)return {state:'cached',skipReason:'history-cache-fresh-or-provider-backoff'};
 const results=await Promise.allSettled(selected.map(async ({league,key,statusKey,priorStatus,old})=>{
  try{
   const data=await fetchHistorical(league,year,{now:now.getTime()});
   await env.LIVE_CACHE.put(key,JSON.stringify(data),{expirationTtl:604800});
   await recordHistoryRevision(env,league,String(year),data.retrievedAt);
   await env.LIVE_CACHE.put(statusKey,JSON.stringify({league,season:year,state:'ready',checkedAt:now.toISOString(),lastCheck:now.toISOString(),lastSuccessfulCheck:now.toISOString(),lastSuccessfulProcessing:now.toISOString(),processedRecords:data.matches.length,matches:data.matches.length,source:data.source,failureReason:null,retryAt:null,consecutiveFailures:0,recoveryState:priorStatus?.consecutiveFailures?'recovered':null}),{expirationTtl:604800});
   console.log('Historical sync ready',league,data.matches.length);
   return {league,processedCount:data.matches.length};
  }catch(error){
   const failureReason=String(error?.message||error).slice(0,200),consecutiveFailures=(priorStatus?.consecutiveFailures||0)+1,retryAt=new Date(now.getTime()+Math.min(24*3600000,30*60000*2**Math.min(consecutiveFailures-1,5))).toISOString();
   await env.LIVE_CACHE.put(statusKey,JSON.stringify({...priorStatus,league,season:year,state:'failed',checkedAt:now.toISOString(),lastCheck:now.toISOString(),lastSuccessfulProcessing:priorStatus?.lastSuccessfulProcessing||old?.retrievedAt||null,processedRecords:0,error:failureReason,failureReason,consecutiveFailures,retryAt,nextScheduledAt:retryAt,recoveryState:'retry-scheduled'}),{expirationTtl:604800});
   throw Error(league+': '+failureReason);
  }
 }));
 const completed=results.filter(r=>r.status==='fulfilled').map(r=>r.value);
 const failures=results.filter(r=>r.status==='rejected').map(r=>String(r.reason?.message||r.reason).slice(0,120));
 if(!completed.length)throw Error(failures[0]||'Historical sync failed');
 if(failures.length)return {state:'degraded',processedCount:completed.reduce((s,c)=>s+(c.processedCount||0),0),leagues:completed.map(c=>c.league),failureReason:failures.join('; ')};
 return {state:'completed',processedCount:completed.reduce((s,c)=>s+(c.processedCount||0),0),leagues:completed.map(c=>c.league)};
}
// Cached strength books keyed by history object identity (rebuilt when the
// history payload changes). One book per league per cycle keeps forecasts O(1).
const bookCache=new WeakMap();
function leagueBook(history,archive){
 const cached=bookCache.get(history);
 const revision=(history.retrievedAt||'')+'|'+(archive?.retrievedAt||'');
 if(cached&&cached.revision===revision)return cached.book;
 const book=new StrengthBook();
 book.addAll([...(archive?.matches||[]),...(history.matches||[])]);
 bookCache.set(history,{revision,book});
 return book;
}

export function attachForecast(match,history,now=Date.now(),archive=null,lineupState=null){
 if(match.status!=='upcoming')return match;
 const pending=reason=>({...match,analysisPending:true,predictionReason:reason});
 if(match.stale||!Number.isFinite(Date.parse(match.kickoff))||Date.parse(match.kickoff)<=now)return pending('Fixture not fresh or kickoff passed');
 if(!Object.hasOwn(historicalLeagues,match.league)&&match.league!=='Saudi Pro League')return pending('Historical competition not supported');
 if(!history||history.league!==match.league||!Array.isArray(history.matches))return pending('Historical cache unavailable');
 const age=now-Date.parse(history.retrievedAt);if(!Number.isFinite(age)||age<0||age>HISTORY_FRESHNESS_MS)return pending('Historical cache expired');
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
 // Resolve fixture identities onto historical team names for the ensemble.
 const historicalNames=[...new Set(history.matches.flatMap(m=>[m.home,m.away]))];
 const homeIdentity=resolveHistoricalTeam(match.league,fixtureProvider,match.home,historicalNames,match.homeProviderTeamId);
 const awayIdentity=resolveHistoricalTeam(match.league,fixtureProvider,match.away,historicalNames,match.awayProviderTeamId);
 const ensembleInput=homeIdentity.name&&awayIdentity.name&&homeIdentity.name!==awayIdentity.name
  ?{home:homeIdentity.name,away:awayIdentity.name}
  :{home:match.home,away:match.away};
 const cutoff=new Date(now).toISOString();
 let f=null;
 try{
  const book=leagueBook(history,archive);
  f=ensembleForecast({...ensembleInput,cutoff,mode:'league',champion:estimate,book});
 }catch{ /* Ensemble failure falls back to the champion below. */ }
 // Champion fallback keeps forecasts available when ensemble evidence is thin.
 const base=f||probabilityForecast(match.home,match.away,estimate);
 const championModel=!f;
 const p=base,r=p.recommendation||{team:null,winProbability:Number.isFinite(Math.max(...p.probs))?Math.max(...p.probs):null,qualifies:false,drawMostLikely:p.probs?p.probs[1]>=Math.max(p.probs[0],p.probs[2]):false},pctNum=x=>Math.round(x*100),pct=x=>pctNum(x)+'%',pctComp=x=>(100-pctNum(x))+'%';
 // Recommendation layer: calibrated probability, confidence bands, risk.
 const identityStatus=['unresolved','ambiguous'].includes(homeIdentity.status)||['unresolved','ambiguous'].includes(awayIdentity.status)?'unresolved':'resolved';
 const historyAgeHours=Number.isFinite(age)?age/3600000:null;
 const recommendationInputs={home:match.home,away:match.away,league:match.league,
  games:Array.isArray(p.games)&&p.games.length===2?p.games:[...estimate.games],
  agreement:f?.agreement||null,h2hSample:f?.h2hSample??0,identityStatus,historyAgeHours,lineupState};
 const recommendation=recommendPick({...recommendationInputs,probs:p.probs})||r;
 const calibratedProbability=recommendation.calibratedProbability??r.winProbability;
 const pick=recommendation.displayLabel
  ?(recommendation.team?recommendation.team+(recommendation.recommendedPick?' · recommended pick':' · strongest outcome (below threshold)'):'No unique favourite')+(recommendation.strongestIsDraw?' · draw most likely':'')
  :(r.team?r.team+(r.qualifies?' win':' · strongest team (below threshold)'):'No unique favorite')+(r.drawMostLikely?' · draw most likely':'');
 const outcomes=[['Winner',recommendation.recommendedPick?recommendation.team:'No recommended winner'],['Strongest team',recommendation.team||r.team||'No unique favourite'],['Draw',pct(p.probs[1])],['Both teams to score',pct(p.btts)],['BTTS No',pctComp(p.btts)],['Total expected goals',(p.homeGoals+p.awayGoals).toFixed(2)],['Over 1.5 goals',pct(p.over15)],['Under 1.5 goals',pctComp(p.over15)],['Over 2.5 goals',pct(p.over25)],['Under 2.5 goals',pctComp(p.over25)],['Over 3.5 goals',pct(p.over35)],['Under 3.5 goals',pctComp(p.over35)],['Most probable exact score',p.exactScore]];
 const forecast={...match,...p,recommendationInputs:{...recommendationInputs,policy:'recommendation-v2'},analysisPending:false,predictionReason:null,ai:false,pick,confidence:pct(calibratedProbability),goals:[p.homeGoals.toFixed(2),p.awayGoals.toFixed(2)],games:Array.isArray(p.games)&&p.games.length===2?p.games:[...estimate.games],teamStrength:estimate.strength,model:f?'ensemble-v2':'venue-poisson-v1',ensembleMode:f?.mode||'league',outcomes,historySource:history.source,historyDate:history.retrievedAt,
  recommendation:{team:recommendation.team??r.team,winProbability:calibratedProbability,qualifies:recommendation.recommendedPick===true,drawMostLikely:recommendation.strongestIsDraw||r.drawMostLikely,
   recommendedPick:recommendation.recommendedPick===true,confidenceBand:recommendation.confidenceBand||null,confidenceLabel:recommendation.confidenceLabel||null,calibratedProbs:recommendation.calibratedProbs||null,threshold:recommendation.threshold||null,eligibilityReasons:recommendation.eligibilityReasons||[],riskLevel:recommendation?.risk?.level||null,riskReasons:recommendation?.risk?.reasons||[],temperature:recommendation.temperature||null,
   displayLabel:recommendation.displayLabel||null},
  risk:recommendation.risk||null,forecastStatus:forecastStatus(match.league)};
 let shadow=null;try{shadow=challenger(history.matches,match.home,match.away,cutoff,estimate)}catch{ /* Shadow failure must not suppress the champion. */ }
 const h2hRows=archive?.league===match.league&&Array.isArray(archive.matches)?[...history.matches,...archive.matches]:history.matches;
 let h2hShadow=null;try{h2hShadow=h2hModel(h2hRows,match.home,match.away,now,estimate)}catch{}
 const meetings=headToHead(h2hRows,match.home,match.away,now);
 const agreement=consensus(forecast,shadow);
 const confidenceGrade={grade:Math.min(...estimate.games)>=8&&(!f||f.agreement.state==='agreement')&&agreement.state==='agreement'?'stronger-evidence':Math.min(...estimate.games)>=6?'moderate-evidence':'limited-evidence',scope:'Historical sample and model agreement, not calibrated probability of correctness',samples:estimate.games};
 if(match.league==='Saudi Pro League')return {...forecast,analysisPending:true,predictionReason:'Saudi experimental forecast awaiting competition-specific validation',verification:{passed:false},recommendation:{...forecast.recommendation,qualifies:false,recommendedPick:false},eligibleForRanking:false,mode:'shadow',pick:forecast.recommendation.team?forecast.recommendation.team+' · experimental estimate':'No unique favorite',outcomes:outcomes.map(([label,value])=>[label,label==='Winner'?'No validated winner':value])};
 const verification=verifyForecast(forecast,now);
 const markets=marketForecast({...forecast,verification,games:forecast.games});
 const status=(market,side)=>market?.qualified&&market.pick===side?' · qualified':' · unqualified';
 const qualifiedOutcomes=outcomes.map(([label,value])=>label==='Both teams to score'?[label,value+status(markets.btts,true)]:label==='BTTS No'?[label,value+status(markets.btts,false)]:label==='Over 2.5 goals'?[label,value+status(markets.over25,true)]:label==='Under 2.5 goals'?[label,value+status(markets.over25,false)]:[label,value]);
 return {...forecast,markets,outcomes:qualifiedOutcomes,restEvidence:{home:restEvidence(h2hRows,match.home,now,match.kickoff),away:restEvidence(h2hRows,match.away,now,match.kickoff)},ensembleShadow:ensemble(forecast,shadow,h2hShadow),h2hShadow,confidenceGrade,consensus:agreement,verification,evidenceScore:evidenceScore({verification,games:forecast.games,historyDate:history.retrievedAt,consensus:agreement,h2hCount:meetings.length},now),headToHead:meetings,evidenceAvailability:{headToHead:{count:meetings.length,usedInProbability:f?true:false},playerAvailability:{state:lineupState||'unavailable',usedInProbability:false,scope:'ESPN provider lineups near kickoff; risk signal only, never a probability input'},calibration:{state:recommendation.temperature?'temperature-v2':'observation-only',usedInProbability:recommendation.temperature!=null}},challenger:shadow,championComponent:{model:'venue-poisson-v1',homeGoals:estimate.homeGoals,awayGoals:estimate.awayGoals,shadow:championModel?null:'component'}};
}

export async function enrichForecasts(matches,env,now=Date.now(),provenance=null){
 if(!env?.LIVE_CACHE)return matches;
 const d=new Date(now),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);
 const leagues=[...new Set(matches.filter(m=>m.status==='upcoming'&&Object.hasOwn(historicalLeagues,m.league)).map(m=>m.league))];
 const histories=new Map(await Promise.all(leagues.map(async l=>[l,await env.LIVE_CACHE.get('history:'+l+':'+year,'json').catch(()=>null)])));
 const archives=new Map(await Promise.all(leagues.map(async l=>[l,await env.LIVE_CACHE.get('history:'+l+':'+(year-1),'json').catch(()=>null)])));
 const cafLeagues=['CAF Champions League','CAF Confederation Cup','Africa Cup of Nations'];
 if(matches.some(m=>m.status==='upcoming'&&m.league==='Saudi Pro League'))histories.set('Saudi Pro League',await env.LIVE_CACHE.get('expanded-history:Saudi Pro League','json').catch(()=>null));
 // Fetch expanded-history for ALL pool competitions (cups, CAF, international, new leagues)
 for(const league of POOL_COMPETITIONS)if(matches.some(m=>m.status==='upcoming'&&m.league===league))histories.set(league,await env.LIVE_CACHE.get('expanded-history:'+league,'json').catch(()=>null));
 const allHistory=[...histories.values()].filter(h=>h&&Array.isArray(h.matches)).flatMap(h=>h.matches);
 // Pooled freshness: the oldest source retrieval timestamp (most conservative).
 const poolSources=[...histories.values()].filter(h=>h&&Array.isArray(h.matches)&&h.matches.length);
 const poolHistoryDate=poolSources.length&&poolSources.every(h=>Number.isFinite(Date.parse(h.retrievedAt))&&Date.parse(h.retrievedAt)<=now)?new Date(Math.min(...poolSources.map(h=>Date.parse(h.retrievedAt)))).toISOString():null;
 // One pooled strength book per cycle serves cross-competition fixtures.
 let poolBook=null;
 // Lineup intelligence near kickoff: read the cached ESPN match summary
 // state for fixtures inside the collection window (bounded reads; the
 // collector only targets matches within -15min..+120min of kickoff).
 const lineupWindow=2*60*60*1000;
 const lineupCandidates=matches.filter(m=>m.status==='upcoming'&&m.providerId&&Number.isFinite(Date.parse(m.kickoff))&&Date.parse(m.kickoff)>now-15*60*1000&&Date.parse(m.kickoff)<=now+lineupWindow);
 const lineupStates=new Map(await Promise.all(lineupCandidates.map(async m=>{
  const cached=await env.LIVE_CACHE.get('match-intelligence:v1:'+m.league+':'+m.providerId,'json').catch(()=>null);
  return [m.league+'|'+String(m.providerId),cached?.lineups?.state||null];
 })));
 const poolForecast=(m)=>{
  try{
   if(!poolBook){poolBook=new StrengthBook();poolBook.addAll(allHistory);}
   const cutoff=new Date(now).toISOString();
   const f=ensembleForecast({home:m.home,away:m.away,cutoff,mode:'pool',book:poolBook,competition:m.league});
   if(!f)return null;
   const historyAgeHours=poolHistoryDate?(now-Date.parse(poolHistoryDate))/3600000:null;
   const evidenceFresh=historyAgeHours!==null&&historyAgeHours<=24;
   const lineupState=lineupStates.get(m.league+'|'+String(m.providerId))||null;
   let recommendation=recommendPick({probs:f.probs,home:m.home,away:m.away,league:m.league,
    games:f.games,agreement:f.agreement,h2hSample:f.h2hSample,identityStatus:'resolved',historyAgeHours,lineupState});
   if(!evidenceFresh&&recommendation)recommendation={...recommendation,recommendedPick:false,eligibilityReasons:[...recommendation.eligibilityReasons,'Pooled historical evidence missing or older than 24 hours']};
   const status=forecastStatus(m.league);
   const pct=x=>Math.round(x*100)+'%';
   const outcomes=[['Winner',recommendation?.recommendedPick?recommendation.team:'No recommended winner'],['Strongest team',recommendation?.team||'No unique favourite'],['Draw',pct(f.probs[1])],['Both teams to score',pct(f.btts)],['BTTS No',(100-Math.round(f.btts*100))+'%'],['Total expected goals',(f.homeGoals+f.awayGoals).toFixed(2)],['Over 1.5 goals',pct(f.over15)],['Under 1.5 goals',(100-Math.round(f.over15*100))+'%'],['Over 2.5 goals',pct(f.over25)],['Under 2.5 goals',(100-Math.round(f.over25*100))+'%'],['Over 3.5 goals',pct(f.over35)],['Under 3.5 goals',(100-Math.round(f.over35*100))+'%'],['Most probable exact score',f.exactScore]];
   return {...m,...f,analysisPending:false,predictionReason:null,model:'ensemble-v2',ensembleMode:'pool',historySource:'pooled',historyDate:poolHistoryDate,
    pick:recommendation?.displayLabel?(recommendation.team?recommendation.team+(recommendation.recommendedPick?' · recommended pick':' · strongest outcome (below threshold)'):'No unique favourite')+(recommendation.strongestIsDraw?' · draw most likely':''):'Pool forecast',
    confidence:pct(recommendation?.calibratedProbability??Math.max(...f.probs)),
    goals:[f.homeGoals.toFixed(2),f.awayGoals.toFixed(2)],
    outcomes,recommendation:{team:recommendation?.team??null,winProbability:recommendation?.calibratedProbability??null,qualifies:recommendation?.recommendedPick===true,drawMostLikely:recommendation?.strongestIsDraw??false,
     recommendedPick:recommendation?.recommendedPick===true,confidenceBand:recommendation?.confidenceBand||null,confidenceLabel:recommendation?.confidenceLabel||null,calibratedProbs:recommendation?.calibratedProbs||null,threshold:recommendation?.threshold||null,eligibilityReasons:recommendation?.eligibilityReasons||[],riskLevel:recommendation?.risk?.level||null,riskReasons:recommendation?.risk?.reasons||[],temperature:recommendation?.temperature||null,displayLabel:recommendation?.displayLabel||null},
    risk:recommendation?.risk||null,forecastStatus:status,
    verification:{passed:verifyForecast({...m,model:'ensemble-v2',probs:f.probs,games:f.games,historyDate:poolHistoryDate},now).passed,reason:[...(status==='verified'?[]:['Experimental competition — model not independently validated']),...verifyForecast({...m,model:'ensemble-v2',probs:f.probs,games:f.games,historyDate:poolHistoryDate},now).reasons],checkedAt:new Date(now).toISOString(),scope:status==='verified'?'Internal consistency; validated competition':'Internal consistency; experimental competition'},
    eligibleForRanking:status==='verified',mode:status==='verified'?'pool':'shadow'};
  }catch(error){console.warn('Pool forecast failed',m.league,String(error?.message||error).slice(0,150));return null;}
 };
 return matches.map(m=>{try{
  if(m.status!=='upcoming')return m;
  const status=forecastStatus(m.league);
  if(status==='unsupported')return {...baselineForecast(m,now),predictionReason:'Competition unsupported by forecast policy — baseline prior applied',evidenceTier:'tier-3-baseline'};
  // Pool competitions (Saudi, UEFA cups, CAF, AFCON, FA Cup) always forecast
  // through the pooled cross-competition book — whether their policy status
  // is verified (UCL, FA Cup, Saudi) or experimental — because their teams
  // are rated from pooled evidence, not a single domestic league history.
  if(POOL_COMPETITIONS.includes(m.league)){
   const pooled=poolForecast(m);
   if(pooled)return {...pooled,evidenceTier:pooled.ensembleMode==='pool'?'tier-2-pool':'tier-1-full'};
   // Tier 2/3: never leave pool fixtures as analysisPending with empty board.
   // Prefer shadow probabilities when available, else baseline prior.
   if(m.league==='Saudi Pro League'){
    const saudiHistory=histories.get('Saudi Pro League');
    const shadow=cafProbabilities(m,saudiHistory,now);
    if(shadow&&Array.isArray(shadow.probs)&&shadow.probs.length===3){
     return {...m,...shadow,analysisPending:false,predictionReason:null,verification:{passed:false,reasons:['Saudi shadow model — experimental'],checkedAt:new Date(now).toISOString()},eligibleForRanking:false,mode:'shadow',evidenceTier:'tier-2-form',forecastStatus:'experimental'};
    }
    return {...baselineForecast(m,now),predictionReason:'Saudi historical collection: insufficient current-season results — baseline prior',cafShadow:shadow};
   }
   const shadow=cafLeagues.includes(m.league)?cafProbabilities(m,histories.get(m.league),now):cupShadow(m,histories.get(m.league),now);
   if(shadow&&Array.isArray(shadow.probs)&&shadow.probs.length===3){
    return {...m,...shadow,analysisPending:false,predictionReason:null,verification:{passed:false,reasons:['Competition shadow model — experimental'],checkedAt:new Date(now).toISOString()},eligibleForRanking:false,mode:'shadow',evidenceTier:'tier-2-form',forecastStatus:status,cafShadow:cafLeagues.includes(m.league)?shadow:null,competitionShadow:cafLeagues.includes(m.league)?null:shadow};
   }
   return {...baselineForecast(m,now),predictionReason:'Insufficient pooled evidence — baseline prior applied',cafShadow:cafLeagues.includes(m.league)?shadow:null,competitionShadow:cafLeagues.includes(m.league)?null:shadow};
  }
  const attached=attachForecast(m,histories.get(m.league),now,archives.get(m.league),lineupStates.get(m.league+'|'+String(m.providerId))||null);
  // If attachForecast still left the match pending (cache missing/expired/thin sample), apply baseline so the board is never empty.
  if(attached?.analysisPending===true||!Array.isArray(attached?.probs)||attached.probs.length!==3){
   const reason=attached?.predictionReason||'Historical cache unavailable or thin sample';
   return {...baselineForecast(m,now),predictionReason:reason+' — baseline prior applied',identityDiagnostics:attached?.identityDiagnostics||null,evidenceTier:'tier-3-baseline'};
  }
  return {...attached,evidenceTier:attached.model==='ensemble-v2'?'tier-1-full':'tier-1-venue'};
 }catch(error){console.warn('Forecast calculation failed',m.league,String(m.providerId||''),String(error?.message||error).slice(0,150));return {...baselineForecast(m,now),predictionReason:'Forecast calculation failed — baseline prior applied: '+String(error?.message||error).slice(0,80)}}}).map(m=>m.status==='upcoming'?{...m,runtimeSourceFingerprint:provenance?.runtimeSourceFingerprint??null,modelCompatibilityFingerprint:provenance?.modelCompatibilityFingerprint??null}:m);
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
 const due=candidates.filter(c=>!(Date.parse(c.priorStatus?.retryAt)>now)&&age(c)>=21600000).sort((a,b)=>age(a)===age(b)?a.league.localeCompare(b.league):age(a)>age(b)?-1:1);
 // Cold-start / recovery: when many leagues have no usable cache, hydrate several in parallel
 // instead of 1/minute so the prediction board is not left at 0 predicted for hours.
 const empty=due.filter(c=>!c.old?.matches?.length || age(c)===Infinity);
 if(empty.length>=3)return empty.slice(0,Math.min(6,empty.length));
 return due[0]?[due[0]]:null;
}

/** Simple Tier-3 baseline when historical / pooled evidence is missing. Always produces probabilities. */
export function baselineForecast(match,now=Date.now()){
 // Standard football home-advantage prior (approx. long-run European top-flight rates).
 const home=0.46, draw=0.27, away=0.27;
 const probs=[home,draw,away];
 const pct=x=>Math.round(x*100)+'%';
 const team=match.home;
 const winProbability=home;
 return {
  ...match,
  analysisPending:false,
  predictionReason:null,
  probs,
  display:[46,27,27],
  homeGoals:1.45,
  awayGoals:1.15,
  btts:0.52,
  over15:0.74,
  over25:0.48,
  over35:0.26,
  exactScore:'1-1',
  exactProbability:0.12,
  model:'baseline-prior-v1',
  ensembleMode:'baseline',
  historySource:'prior',
  historyDate:new Date(now).toISOString(),
  pick:team+' · baseline prior (limited evidence)',
  confidence:pct(winProbability),
  goals:['1.45','1.15'],
  games:[0,0],
  outcomes:[['Winner','Baseline home edge'],['Strongest team',team],['Draw',pct(draw)],['Both teams to score',pct(0.52)],['BTTS No',pct(0.48)],['Total expected goals','2.60'],['Over 2.5 goals',pct(0.48)],['Under 2.5 goals',pct(0.52)],['Most probable exact score','1-1']],
  recommendation:{
   team,
   winProbability,
   qualifies:false,
   drawMostLikely:false,
   recommendedPick:false,
   confidenceBand:'limited-evidence',
   confidenceLabel:'baseline prior',
   calibratedProbs:probs,
   threshold:null,
   eligibilityReasons:['Insufficient historical sample — baseline home-advantage prior applied'],
   riskLevel:'high',
   riskReasons:['No venue/history sample; prior only'],
   temperature:null,
   displayLabel:team+' · baseline prior'
  },
  risk:{level:'high',reasons:['No venue/history sample; prior only']},
  forecastStatus:'experimental',
  verification:{passed:false,reasons:['Baseline prior — not independently validated'],checkedAt:new Date(now).toISOString(),scope:'Prior only; not historical model'},
  eligibleForRanking:false,
  mode:'baseline',
  evidenceTier:'tier-3-baseline'
 };
}
