import {promotionReview} from './model-policy.mjs';
// Mandatory joint acceptance targets. This supersedes all prior prediction
// performance targets: recommended win rate >= 0.85, recommendation coverage
// >= 0.90, verified prediction coverage >= 0.99 — all on the SAME eligible
// fixture population. The three must hold together; no metric is traded for
// another. Verified coverage uses the strict (Tier 1) gate; recommendation
// coverage uses the broad-coverage tier; win rate is over settled recommendations.
export const TARGETS=Object.freeze({
 recommendedWinRate:0.85,
 recommendationCoverage:0.90,
 verifiedPredictionCoverage:0.99,
 minimumSettled:500,
});
// Joint target check on a metrics object. Used by the optimization loop to
// decide whether a candidate has met all three targets simultaneously.
export function meetsJointTargets(metrics){
 const wr=metrics?.recommendedWinRate, cov=metrics?.recommendationCoverage, vc=metrics?.verifiedPredictionCoverage, settled=metrics?.settledRecommendations;
 return Number.isFinite(wr)&&wr>=TARGETS.recommendedWinRate
  && Number.isFinite(cov)&&cov>=TARGETS.recommendationCoverage
  && Number.isFinite(vc)&&vc>=TARGETS.verifiedPredictionCoverage
  && Number.isInteger(settled)&&settled>=TARGETS.minimumSettled;
}
export function optimizationDecision(candidate){
 const policy=promotionReview(candidate);
 const reasons=[...policy.reasons];
 const n=candidate?.settledRecommendations,total=candidate?.eligibleFixtures,wins=candidate?.wonRecommendations,verified=candidate?.verifiedPredictions;
 // Strict validity: counts must be consistent integers (wins<=settled<=verified<=eligible).
 const valid=Number.isInteger(n)&&Number.isInteger(total)&&Number.isInteger(wins)&&Number.isInteger(verified)
  &&total>0&&n>0&&n<=total&&verified>=n&&verified<=total&&wins>=0&&wins<=n;
 const accuracy=valid?wins/n:null,coverage=valid?n/total:null,verifiedCoverage=valid?verified/total:null;
 if(!valid||n<TARGETS.minimumSettled)reasons.push('Insufficient settled recommendation evidence (minimum '+TARGETS.minimumSettled+')');
 if(accuracy===null||accuracy<TARGETS.recommendedWinRate)reasons.push('Recommended win rate below '+TARGETS.recommendedWinRate+' target');
 if(coverage===null||coverage<TARGETS.recommendationCoverage)reasons.push('Recommendation coverage below '+TARGETS.recommendationCoverage+' target');
 if(verifiedCoverage===null||verifiedCoverage<TARGETS.verifiedPredictionCoverage)reasons.push('Verified prediction coverage below '+TARGETS.verifiedPredictionCoverage+' target');
 const meets=valid&&accuracy>=TARGETS.recommendedWinRate&&coverage>=TARGETS.recommendationCoverage&&verifiedCoverage>=TARGETS.verifiedPredictionCoverage&&n>=TARGETS.minimumSettled;
 // Even when all three joint targets are met, automatic promotion stays off:
 // the candidate still requires independent manual release review.
 return {state:reasons.length?'retain-champion':(policy.eligibleForManualReview?'manual-review':'retain-champion'),reasons,accuracy,coverage,verifiedCoverage,meetsJointTargets:meets,targets:TARGETS,activeModel:policy.activeModel,automaticPromotion:false};
}
export function researchQueue(recommendations){
 return (Array.isArray(recommendations)?recommendations:[]).filter(r=>typeof r?.league==='string'&&Number.isInteger(r.sample)&&r.sample>=0).map(r=>({league:r.league,task:r.sample<100?'collect-evidence':Number.isFinite(r.gap)&&r.gap<-.1?'calibration-review':Array.isArray(r.candidates)&&r.candidates.length?'paired-candidate-review':'monitor',sample:r.sample,automaticPromotion:false}));
}
