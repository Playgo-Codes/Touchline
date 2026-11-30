import {futureHoldout} from './future-holdout.mjs';
import {modelPolicy,promotionReview} from './model-policy.mjs';
import {compareModels} from './model-comparison.mjs';
export function learningReview(rows){
 const clean=rows.filter(r=>r.result?.secondary?.state!=='conflict'&&[0,1,2].includes(r.result?.actual));
 const leagues=Object.fromEntries([...new Set(clean.map(r=>r.forecast.league))].map(league=>{
 const sample=clean.filter(r=>r.forecast.league===league);
 const candidates=['challenger','h2hShadow','ensembleShadow'].map(field=>{const c=compareModels(sample,field);const gain=c.paired&&c.champion.logLoss>0?(c.champion.logLoss-c.challenger.logLoss)/c.champion.logLoss:null;return {field,chronologicalReview:futureHoldout(sample,field),promotion:promotionReview({model:field==='challenger'?'venue-form-challenger-v1':field==='ensembleShadow'?'ensemble-shadow-v1':'h2h-shadow-v1',paired:c.paired,relativeLogLossGain:gain,brierImprovement:c.brierImprovement}),paired:c.paired,relativeLogLossGain:gain,brierImprovement:c.brierImprovement,state:c.paired<100?'collecting':gain>=.01&&c.brierImprovement>0?'review-candidate':'retain-champion'}});
 return [league,{sample:sample.length,candidates,automaticPromotion:false}];
 }));
 const failures=clean.filter(r=>r.forecast.recommendation?.team&&r.result.correct===false);
 const recommendations=Object.entries(leagues).map(([league,review])=>{const picks=clean.filter(r=>r.forecast.league===league&&r.forecast.recommendation?.team&&Number.isFinite(r.forecast.recommendation.winProbability));const n=picks.length,observed=n?picks.filter(r=>r.result.correct===true).length/n:null,expected=n?picks.reduce((s,r)=>s+r.forecast.recommendation.winProbability,0)/n:null;const gap=n?observed-expected:null;const candidates=review.candidates.filter(c=>c.state==='review-candidate').map(c=>c.field);return {league,sample:n,observed,expected,gap,candidates,action:n<100?'Collect more settled team predictions':gap<-.1?'Investigate overconfidence using a separate validation sample':candidates.length?'Review paired candidate and chronological evidence manually':'Retain champion and continue monitoring',automaticPromotion:false}});
 return {recommendations,policy:modelPolicy,leagues,failures:{draw:failures.filter(r=>r.result.actual===1).length,opponent:failures.filter(r=>r.result.actual!==1).length,highConfidence:failures.filter(r=>r.forecast.recommendation.winProbability>=.7).length},actions:clean.length<100?['Collect more settled forecasts']:['Review league calibration and high-confidence misses','Validate candidates on a separate future sample before promotion'],automaticPromotion:false,scope:'Observed outcomes, not causal explanations'};
}
