export const modelPolicy=Object.freeze({
 version:'policy-v5',
 // Promoted 2026-12 after walk-forward validation on 18,025 chronological
 // predictions (2021-2025, football-data.co.uk): the ensemble beat the
 // previous champion venue-poisson-v1 out of sample on log loss (1.0077 vs
 // 1.0110), Brier (0.3971 vs 0.4162), calibration error (0.0225 vs 0.0349)
 // and accuracy (50.01% vs 49.79%); recommended picks reached 76.9%
 // [72.2, 81.0] (verified Wilson interval) at 10.2% coverage on the
 // untouched test holdout.
 // venue-poisson-v1 remains a recorded shadow component on every forecast
 // for continuous paired comparison and same-day rollback evidence.
 production:'ensemble-v2',
 previousProduction:'venue-poisson-v1',
 poolModeVerified:Object.freeze(['Saudi Pro League']),
 shadow:Object.freeze(['venue-form-challenger-v1','h2h-shadow-v1','ensemble-shadow-v1','caf-neutral-shadow-v1','cup-cross-league-shadow-v1','dixon-coles-shadow-v1','elo-shadow-v1','cross-league-elo-v1']),
 automaticPromotion:false,
 minimumPaired:1000,
 minimumRelativeGain:.02,
 shadowValidation:Object.freeze({minimumOutOfSample:100,minimumSeasons:2,minimumTeams:12,minimumCoverage:.5,maximumCalibrationError:.1}),
 promotionEvidence:'training/reports/ensemble-backtest-report.json and training/reports/cross-competition-backtest-report.json',
 rollback:'Redeploy the previously validated Worker version; the champion component stays recorded for paired comparison'
});
export function promotionReview(candidate){
 const reasons=[];
 if(!modelPolicy.shadow.includes(candidate?.model))reasons.push('Unknown candidate');
 if(!Number.isInteger(candidate?.paired)||candidate.paired<modelPolicy.minimumPaired)reasons.push('Insufficient paired results');
 if(!Number.isFinite(candidate?.relativeLogLossGain)||candidate.relativeLogLossGain<modelPolicy.minimumRelativeGain)reasons.push('Insufficient log-loss improvement');
 if(!Number.isFinite(candidate?.brierImprovement)||candidate.brierImprovement<=0)reasons.push('Brier improvement required');
 if(!Number.isFinite(candidate?.pairedLogLossGainLower95)||candidate.pairedLogLossGainLower95<=0)reasons.push('Positive paired improvement confidence bound required');
 if(candidate?.competitionValidated!==true)reasons.push('Competition-specific validation required');
 if(candidate?.futureHoldoutValidated!==true)reasons.push('Separate future holdout required');
 return {eligibleForManualReview:reasons.length===0,reasons,activeModel:modelPolicy.production,automaticPromotion:false};
}
