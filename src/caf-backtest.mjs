import {attachForecast} from './predictions.mjs';
import {cafProbabilities} from './caf-model.mjs';
import {scoreChronologicalRows} from './model-validation.mjs';
import {modelPolicy} from './model-policy.mjs';
import {cupCompetitions} from './cup-model.mjs';
import {backtestCup,cupEvidenceDiagnostics} from './cup-backtest.mjs';
import {dixonColesCandidate,eloCandidate,evaluateCandidates} from './model-candidates.mjs';
export function backtestCAF(league,history){
 const rows=(history?.matches||[]).filter(r=>r.league===league&&/^\d{4}-\d{2}-\d{2}$/.test(r.date||'')&&Number.isFinite(Date.parse(r.date))&&new Date(Date.parse(r.date)).toISOString().slice(0,10)===r.date&&typeof r.home==='string'&&typeof r.away==='string'&&r.home!==r.away&&Number.isInteger(r.homeGoals)&&Number.isInteger(r.awayGoals)&&r.homeGoals>=0&&r.awayGoals>=0&&r.homeGoals<=30&&r.awayGoals<=30).sort((a,b)=>a.date.localeCompare(b.date));
 const evaluatedRows=[],qualifiedRows=[];
 for(const r of rows.slice(-200)){
 const now=Date.parse(r.date),prior=rows.filter(x=>x.date<r.date);
 const p=cafProbabilities({league,home:r.home,away:r.away,status:'upcoming',kickoff:new Date(now+3600000).toISOString()},{league,matches:prior,retrievedAt:new Date(now).toISOString()},now);
 if(!p)continue;
 const actual=r.homeGoals>r.awayGoals?0:r.homeGoals===r.awayGoals?1:2;
 const counts=[1,1,1];for(const x of prior)counts[x.homeGoals>x.awayGoals?0:x.homeGoals===x.awayGoals?1:2]++;
 evaluatedRows.push({date:r.date,actual,probs:p.probs,dixonColes:dixonColesCandidate(prior,r.home,r.away,p),eloShadow:eloCandidate(prior,r.home,r.away),baseline:counts.map(n=>n/(prior.length+3))});
 const recommendation=p.recommendation;if(recommendation.team&&recommendation.winProbability>=.5&&recommendation.winProbability>p.probs[1])qualifiedRows.push({actual,pick:recommendation.team===r.home?0:2});
 }
 const scored=scoreChronologicalRows(evaluatedRows),evaluated=evaluatedRows.length,tested=rows.slice(-200).length;
 const seasons=new Set(rows.map(r=>r.season).filter(Number.isInteger)),teams=new Set(rows.flatMap(r=>[r.homeProviderTeamId||r.home,r.awayProviderTeamId||r.away]));
 const qualified=qualifiedRows.length,qualifiedAccuracy=qualified?qualifiedRows.filter(row=>row.pick===row.actual).length/qualified:null;
 const reviewEligible=evaluated>=modelPolicy.shadowValidation.minimumOutOfSample&&seasons.size>=modelPolicy.shadowValidation.minimumSeasons&&teams.size>=modelPolicy.shadowValidation.minimumTeams&&evaluated/tested>=modelPolicy.shadowValidation.minimumCoverage&&scored.model.brier<scored.baseline.brier&&scored.model.logLoss<scored.baseline.logLoss&&scored.calibrationError<=modelPolicy.shadowValidation.maximumCalibrationError;
 const competitionModels=evaluateCandidates(evaluatedRows,tested);
 return {league,mode:'chronological-retrospective-shadow',method:'Strict prior-date walk-forward; same-day results excluded',available:rows.length,evaluated,skipped:tested-evaluated,coverage:tested?evaluated/tested:0,accuracy:scored.model.accuracy,baselineAccuracy:scored.baseline.accuracy,brier:scored.model.brier,logLoss:scored.model.logLoss,baselineBrier:scored.baseline.brier,baselineLogLoss:scored.baseline.logLoss,calibration:scored.calibration,calibrationError:scored.calibrationError,qualified,qualifiedAccuracy,models:competitionModels,reviewEligible,modelEnabled:false,productionRecommendationsEnabled:false,evidenceLimitations:['Strictly prior-date training; same-day scores excluded','Provider identity and competition-stage coverage may be incomplete','Candidate metrics remain shadow-only']};
}

export function backtestSaudi(history){
 const league='Saudi Pro League';
 const candidates=(history?.matches||[]).filter(r=>r.league===league&&/^\d{4}-\d{2}-\d{2}$/.test(r.date||'')&&Number.isFinite(Date.parse(r.date))&&new Date(Date.parse(r.date)).toISOString().slice(0,10)===r.date&&typeof r.home==='string'&&typeof r.away==='string'&&r.home!==r.away&&Number.isInteger(r.homeGoals)&&Number.isInteger(r.awayGoals)&&r.homeGoals>=0&&r.awayGoals>=0&&r.homeGoals<=30&&r.awayGoals<=30).sort((a,b)=>a.date.localeCompare(b.date));
 const validId=id=>/^\d{1,20}$/.test(String(id??''));
 const byId=new Map(),conflicts=new Set();
 for(const row of candidates){
  if(!validId(row.providerId)||!validId(row.homeProviderTeamId)||!validId(row.awayProviderTeamId)||String(row.homeProviderTeamId)===String(row.awayProviderTeamId))continue;
  const id=String(row.providerId),signature=JSON.stringify([row.date,String(row.homeProviderTeamId),String(row.awayProviderTeamId),row.homeGoals,row.awayGoals,row.season]);
  if(byId.has(id)&&byId.get(id).signature!==signature)conflicts.add(id);
  else if(!byId.has(id))byId.set(id,{row,signature});
 }
 const rows=[...byId.entries()].filter(([id])=>!conflicts.has(id)).map(([,entry])=>entry.row);
 const tested=rows.slice(-200),evaluatedRows=[];
 for(const row of tested){
  const now=Date.parse(row.date),year=new Date(now).getUTCFullYear()-(new Date(now).getUTCMonth()<6?1:0);
  const prior=rows.filter(r=>r.date<row.date&&Date.parse(r.date)>=Date.UTC(year,6,1));
  const p=attachForecast({league,home:row.home,away:row.away,providerId:row.providerId,fixtureProvider:row.fixtureProvider,homeProviderTeamId:row.homeProviderTeamId,awayProviderTeamId:row.awayProviderTeamId,status:'upcoming',stale:false,kickoff:new Date(now+3600000).toISOString()},{league,matches:prior,retrievedAt:new Date(now).toISOString()},now);
  if(!Array.isArray(p.probs)||p.probs.length!==3||!p.probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||Math.abs(p.probs.reduce((a,b)=>a+b,0)-1)>1e-6||p.mode!=='shadow')continue;
  const actual=row.homeGoals>row.awayGoals?0:row.homeGoals===row.awayGoals?1:2;
  const counts=[1,1,1];for(const r of prior)counts[r.homeGoals>r.awayGoals?0:r.homeGoals===r.awayGoals?1:2]++;
  evaluatedRows.push({date:row.date,season:row.season,homeId:String(row.homeProviderTeamId),awayId:String(row.awayProviderTeamId),actual,probs:p.probs,baseline:counts.map(n=>n/(prior.length+3))});
 }
 const scored=scoreChronologicalRows(evaluatedRows),evaluated=evaluatedRows.length,coverage=tested.length?evaluated/tested.length:0;
 const seasons=new Set(evaluatedRows.map(r=>r.season).filter(Number.isInteger)),teams=new Set(evaluatedRows.flatMap(r=>[r.homeId,r.awayId]));
 const policy=modelPolicy.shadowValidation;
 const reviewEligible=evaluated>=policy.minimumOutOfSample&&seasons.size>=policy.minimumSeasons&&teams.size>=policy.minimumTeams&&coverage>=policy.minimumCoverage&&scored.model.brier<scored.baseline.brier&&scored.model.logLoss<scored.baseline.logLoss&&scored.calibrationError<=policy.maximumCalibrationError;
 return {league,mode:'chronological-retrospective-shadow',method:'Production Saudi estimator; strict prior-date current-season training',available:rows.length,evaluated,skipped:tested.length-evaluated,coverage,accuracy:scored.model.accuracy,baselineAccuracy:scored.baseline.accuracy,brier:scored.model.brier,baselineBrier:scored.baseline.brier,logLoss:scored.model.logLoss,baselineLogLoss:scored.baseline.logLoss,calibrationError:scored.calibrationError,seasons:seasons.size,teams:teams.size,reviewEligible,modelEnabled:false,productionRecommendationsEnabled:false};
}

const cups=['CAF Champions League','CAF Confederation Cup','Africa Cup of Nations'];
const competitions=[...cups,...cupCompetitions,'Saudi Pro League'];
const backtestKey=league=>(cupCompetitions.includes(league)?'cup-backtest-v3:':'caf-backtest-v2:')+league;
export async function syncCAFBacktest(env,now=Date.now()){
 const slot=Math.floor(now/60000);if(slot%15!==1)return {state:'waiting'};
 const league=competitions[Math.floor(slot/15)%competitions.length],key=backtestKey(league);
 const history=await env.LIVE_CACHE.get('expanded-history:'+league,'json');
 if(!history?.matches?.length)return {state:'waiting',skipReason:'historical-sample-unavailable'};
 const previous=await env.LIVE_CACHE.get(key,'json');
 if(previous&&now-Date.parse(previous.checkedAt)<86400000&&(!cupCompetitions.includes(league)||(previous.historyRetrievedAt===history.retrievedAt&&previous.historyImportedAt===history.openFootballImportedAt&&previous.available===history.matches.length)))return {state:'cached',skipReason:'evaluation-cache-fresh'};
 const result={...(league==='Saudi Pro League'?backtestSaudi(history):cupCompetitions.includes(league)?backtestCup(league,history):backtestCAF(league,history)),checkedAt:new Date(now).toISOString(),historyRetrievedAt:history.retrievedAt,historyImportedAt:history.openFootballImportedAt};
 await env.LIVE_CACHE.put(key,JSON.stringify(result),{expirationTtl:604800});
 return {state:'completed',processedCount:result.evaluated};
}
export async function cafBacktestHealth(env){
 return Promise.all(competitions.map(async league=>{
  const cached=await env.LIVE_CACHE.get(backtestKey(league),'json').catch(()=>null);
  const result=cached||{league,mode:'chronological-retrospective-shadow',evaluated:0,accuracy:null,baselineAccuracy:null,brier:null,baselineBrier:null,logLoss:null,baselineLogLoss:null,coverage:0,reviewEligible:false,modelEnabled:false,productionRecommendationsEnabled:false};
  if(!cupCompetitions.includes(league))return result;
  const history=await env.LIVE_CACHE.get('expanded-history:'+league,'json').catch(()=>null);
  const evidenceDiagnostics=cupEvidenceDiagnostics(league,history);
  return {...result,available:history?.matches?.length??0,evidenceDiagnostics,evidenceState:history?'available':'unavailable',backtestState:cached?'evaluated':'awaiting-scheduled-backtest',currentHistoryRetrievedAt:history?.retrievedAt??null};
 }));
}
