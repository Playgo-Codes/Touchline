import {promotionReview} from './model-policy.mjs';
export function optimizationDecision(candidate){
 const policy=promotionReview(candidate);
 const reasons=[...policy.reasons];
 const n=candidate?.settledRecommendations,total=candidate?.eligibleFixtures,wins=candidate?.wonRecommendations;
 const valid=Number.isInteger(n)&&Number.isInteger(total)&&Number.isInteger(wins)&&total>0&&n>0&&n<=total&&wins>=0&&wins<=n;
 const accuracy=valid?wins/n:null,coverage=valid?n/total:null;
 if(!valid||n<500)reasons.push('Insufficient settled recommendation evidence');
 if(accuracy===null||accuracy<.75)reasons.push('Recommendation accuracy below target');
 if(coverage===null||coverage<.20)reasons.push('Recommendation coverage below target');
 return {state:reasons.length?'retain-champion':'manual-review',reasons,accuracy,coverage,activeModel:policy.activeModel,automaticPromotion:false};
}
export function researchQueue(recommendations){
 return (Array.isArray(recommendations)?recommendations:[]).filter(r=>typeof r?.league==='string'&&Number.isInteger(r.sample)&&r.sample>=0).map(r=>({league:r.league,task:r.sample<100?'collect-evidence':Number.isFinite(r.gap)&&r.gap<-.1?'calibration-review':Array.isArray(r.candidates)&&r.candidates.length?'paired-candidate-review':'monitor',sample:r.sample,automaticPromotion:false}));
}
