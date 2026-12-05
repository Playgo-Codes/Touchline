import {evaluateProspective} from './prospective-evaluation.mjs';
import {freezeCandidate} from './prospective-candidate.mjs';
import {adaptiveEnsembleReview} from './adaptive-ensemble-review.mjs';
import {calibrationReview} from './calibration.mjs';
import {futureHoldout} from './future-holdout.mjs';
export function researchHandlers(storage,rows,review,loadProspectiveRows,modelCompatibilityFingerprint){
 const run=async t=>{
 const sample=rows.filter(r=>r.forecast?.league===t.league&&r.result?.secondary?.state!=='conflict'&&[0,1,2].includes(r.result?.actual)&&Date.parse(r.forecast.recordedAt)<Date.parse(r.forecast.kickoff)&&Date.parse(r.result.settledAt)>=Date.parse(r.forecast.kickoff));
 const report=review.recommendations.find(r=>r.league===t.league);
 if(!report)throw Error('Missing competition review');
 let evidence;
 switch(t.task){
 case 'collect-evidence':evidence={settled:sample.length,recommendations:report.sample,shortfall:Math.max(0,100-report.sample),state:'awaiting evidence'};break;
 case 'calibration-review':evidence=calibrationReview(sample);break;
 case 'paired-candidate-review':{const fitted=adaptiveEnsembleReview(sample.filter(r=>r.forecast.modelCompatibilityFingerprint===modelCompatibilityFingerprint)).leagues[t.league]??{state:'collecting'};const improved=fitted.state==='retrospective-review'&&fitted.championWeight<1&&fitted.candidate.logLoss<fitted.baseline.logLoss&&fitted.candidate.brier<fitted.baseline.brier;evidence={comparisons:Object.fromEntries(['challenger','h2hShadow','ensembleShadow'].map(field=>[field,futureHoldout(sample,field)])),fitted,frozenCandidate:improved?await freezeCandidate(storage,t.league,fitted,Date.now(),modelCompatibilityFingerprint):null,decision:improved?'prospective-validation-required':'retain-champion',futureHoldoutValidated:false};break;}
 case 'monitor':evidence={sample:report.sample,observed:report.observed,expected:report.expected,gap:report.gap};break;
 default:throw Error('Unknown research task');
 }
 const frozen=await storage.get('prospective-candidate:'+t.league);
 if(frozen){const prospective=evaluateProspective(loadProspectiveRows?await loadProspectiveRows(frozen):sample,frozen);await storage.put('prospective-evaluation:'+t.league,{...prospective,checkedAt:new Date().toISOString(),sampleScope:loadProspectiveRows?'Lifetime candidate ledger cohort':'Recent scheduler ledger window; not lifetime cohort'});}
 await storage.put('optimization-result:'+t.id,{task:t.task,league:t.league,evidence,checkedAt:new Date().toISOString(),scope:'Research diagnostics only',automaticPromotion:false});
 };
 return Object.fromEntries(['collect-evidence','calibration-review','paired-candidate-review','monitor'].map(k=>[k,run]));
}
