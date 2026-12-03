import {cupCompetitions,cupShadow,competitionStage} from './cup-model.mjs';
import {modelPolicy} from './model-policy.mjs';
import {scoreChronologicalRows} from './model-validation.mjs';
import {dixonColesCandidate,eloCandidate,evaluateCandidates} from './model-candidates.mjs';

export function cupEvidenceDiagnostics(league,history){
 const counts={wrongCompetition:0,invalidDate:0,invalidScore:0,invalidIdentity:0,unknownVenue:0,neutralVenue:0,missingStage:0,unsupportedStage:0,eligible:0};
 for(const row of history?.matches||[]){
  if(row.league!==league)counts.wrongCompetition++;
  else if(!/^\d{4}-\d{2}-\d{2}$/.test(row.date||'')||!Number.isFinite(Date.parse(row.date))||new Date(Date.parse(row.date)).toISOString().slice(0,10)!==row.date)counts.invalidDate++;
  else if(![row.homeGoals,row.awayGoals].every(n=>Number.isInteger(n)&&n>=0&&n<=30))counts.invalidScore++;
  else if(!/^\d+$/.test(String(row.homeProviderTeamId||''))||!/^\d+$/.test(String(row.awayProviderTeamId||''))||String(row.homeProviderTeamId)===String(row.awayProviderTeamId))counts.invalidIdentity++;
  else if(row.neutralSite===true)counts.neutralVenue++;
  else if(row.neutralSite!==false)counts.unknownVenue++;
  else if(typeof row.stage!=='string'||!row.stage.trim())counts.missingStage++;
  else if(!competitionStage(league,row.stage))counts.unsupportedStage++;
  else counts.eligible++;
 }
 return counts;
}

export function backtestCup(league,history){
 if(!cupCompetitions.includes(league))throw Error('Unsupported cup competition');
 const rows=(history?.matches||[]).filter(row=>row.league===league&&/^\d{4}-\d{2}-\d{2}$/.test(row.date||'')&&Number.isFinite(Date.parse(row.date))&&Number.isInteger(row.homeGoals)&&Number.isInteger(row.awayGoals)&&row.homeGoals>=0&&row.awayGoals>=0&&row.homeGoals<=30&&row.awayGoals<=30&&/^\d+$/.test(String(row.homeProviderTeamId||''))&&/^\d+$/.test(String(row.awayProviderTeamId||''))&&row.homeProviderTeamId!==row.awayProviderTeamId&&row.neutralSite===false&&typeof row.stage==='string').sort((a,b)=>a.date.localeCompare(b.date));
 const tested=rows.slice(-200),evaluatedRows=[];
 for(const row of tested){
  const prior=rows.filter(candidate=>candidate.date<row.date),now=Date.parse(row.date+'T00:00:00Z');
  const match={...row,status:'upcoming',stale:false,kickoff:new Date(now+3600000).toISOString()};
  const forecast=cupShadow(match,{league,retrievedAt:new Date(now).toISOString(),matches:prior},now);
  if(!forecast)continue;
  const training=prior.filter(candidate=>candidate.league===league&&candidate.date<row.date&&Date.parse(candidate.date)>=now-730*86400000&&competitionStage(candidate.league,candidate.stage)===forecast.competitionFormat&&candidate.neutralSite===false&&/^\d+$/.test(String(candidate.homeProviderTeamId||''))&&/^\d+$/.test(String(candidate.awayProviderTeamId||''))&&candidate.homeProviderTeamId!==candidate.awayProviderTeamId&&Number.isInteger(candidate.homeGoals)&&Number.isInteger(candidate.awayGoals)&&candidate.homeGoals>=0&&candidate.awayGoals>=0&&candidate.homeGoals<=30&&candidate.awayGoals<=30);
  const eloTraining=training.map(candidate=>({...candidate,home:String(candidate.homeProviderTeamId),away:String(candidate.awayProviderTeamId)}));
  const estimate={homeGoals:forecast.homeGoals,awayGoals:forecast.awayGoals};
  const actual=row.homeGoals>row.awayGoals?0:row.homeGoals===row.awayGoals?1:2;
  const counts=[1,1,1];for(const candidate of prior)counts[candidate.homeGoals>candidate.awayGoals?0:candidate.homeGoals===candidate.awayGoals?1:2]++;
  evaluatedRows.push({date:row.date,actual,probs:forecast.probs,dixonColes:dixonColesCandidate(training,row.homeProviderTeamId,row.awayProviderTeamId,estimate),eloShadow:eloCandidate(eloTraining,String(row.homeProviderTeamId),String(row.awayProviderTeamId)),baseline:counts.map(count=>count/(prior.length+3))});
 }
 const scored=scoreChronologicalRows(evaluatedRows),evaluated=evaluatedRows.length,models=evaluateCandidates(evaluatedRows,tested.length);
 const seasons=new Set(rows.map(row=>row.season).filter(Number.isInteger)),teams=new Set(rows.flatMap(row=>[row.homeProviderTeamId,row.awayProviderTeamId]));
 const coverage=tested.length?evaluated/tested.length:0;
 const reviewEligible=evaluated>=modelPolicy.shadowValidation.minimumOutOfSample&&seasons.size>=modelPolicy.shadowValidation.minimumSeasons&&teams.size>=modelPolicy.shadowValidation.minimumTeams&&coverage>=modelPolicy.shadowValidation.minimumCoverage&&scored.model.brier<scored.baseline.brier&&scored.model.logLoss<scored.baseline.logLoss&&scored.calibrationError<=modelPolicy.shadowValidation.maximumCalibrationError;
 return {league,mode:'chronological-retrospective-shadow',method:'Strict prior-date walk-forward; same-day results excluded',evidenceDiagnostics:cupEvidenceDiagnostics(league,history),available:history?.matches?.length||0,eligible:rows.length,evaluated,skipped:tested.length-evaluated,coverage,accuracy:scored.model.accuracy,baselineAccuracy:scored.baseline.accuracy,brier:scored.model.brier,baselineBrier:scored.baseline.brier,logLoss:scored.model.logLoss,baselineLogLoss:scored.baseline.logLoss,calibration:scored.calibration,calibrationError:scored.calibrationError,models,seasons:seasons.size,teams:teams.size,reviewEligible,modelEnabled:false,productionRecommendationsEnabled:false,evidenceLimitations:['Only prior completed matches with verified provider team IDs are included','Neutral-site fixtures and unsupported competition stages are excluded','Shadow model results are not production recommendations']};
}
