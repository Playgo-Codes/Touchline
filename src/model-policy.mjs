export const modelPolicy=Object.freeze({version:'policy-v4',production:'venue-poisson-v1',shadow:Object.freeze(['venue-form-challenger-v1','h2h-shadow-v1','ensemble-shadow-v1','caf-neutral-shadow-v1','cup-cross-league-shadow-v1','dixon-coles-shadow-v1','elo-shadow-v1','cross-league-elo-v1']),automaticPromotion:false,minimumPaired:1000,minimumRelativeGain:.02,shadowValidation:Object.freeze({minimumOutOfSample:100,minimumSeasons:2,minimumTeams:12,minimumCoverage:.5,maximumCalibrationError:.1})});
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
