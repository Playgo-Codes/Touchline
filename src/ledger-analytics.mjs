import {learningReview} from './learning-review.mjs';
import {calibrationReview} from './calibration.mjs';
import {compareModels} from './model-comparison.mjs';
export function summarize(rows){
 const conflicts=rows.filter(r=>r.result?.secondary?.state==='conflict');
 const settled=rows.filter(r=>r.result&&r.result.secondary?.state!=='conflict');
 const picks=settled.filter(r=>r.forecast.recommendation?.team);
 const metrics=rs=>({count:rs.length,accuracy:rs.length?rs.filter(r=>r.result.correct).length/rs.length:null});
 const groups=key=>Object.fromEntries([...new Set(picks.map(r=>r.forecast[key]))].map(k=>[k,metrics(picks.filter(r=>r.forecast[key]===k))]));
 const calibration=Array.from({length:10},(_,i)=>{const rs=picks.filter(r=>Math.min(9,Math.floor(r.forecast.recommendation.winProbability*10))===i);return {lower:i/10,count:rs.length,predicted:rs.length?rs.reduce((s,r)=>s+r.forecast.recommendation.winProbability,0)/rs.length:null,observed:metrics(rs).accuracy}});
 const confidence=picks.filter(r=>Number.isFinite(r.forecast.recommendation.winProbability));
 const expected=confidence.length?confidence.reduce((s,r)=>s+r.forecast.recommendation.winProbability,0)/confidence.length:null;
 const observed=metrics(confidence).accuracy;
 const n=picks.length,rate=metrics(picks).accuracy,z=1.96;
 const interval=n?[(rate+z*z/(2*n)-z*Math.sqrt(rate*(1-rate)/n+z*z/(4*n*n)))/(1+z*z/n),(rate+z*z/(2*n)+z*Math.sqrt(rate*(1-rate)/n+z*z/(4*n*n)))/(1+z*z/n)].map(x=>Math.max(0,Math.min(1,x))):null;
 const diagnostics={sampleSize:n,minimumSample:100,readyForReview:n>=100,expectedAccuracy:expected,observedAccuracy:observed,calibrationGap:expected===null?null:observed-expected,accuracyInterval95:interval,drawFailures:picks.filter(r=>!r.result.correct&&r.result.actual===1).length,opposingTeamFailures:picks.filter(r=>!r.result.correct&&r.result.actual!==1).length,independentlyVerified:settled.filter(r=>r.result.verification==='independent').length,secondaryCorroborated:settled.filter(r=>r.result.secondary?.state==='corroborated').length,secondaryConflicts:conflicts.length,automaticModelChanges:false};
 const evidenceBands=Object.fromEntries(['limited','moderate','stronger','unknown'].map(b=>{const rs=confidence.filter(r=>{const g=r.forecast.games;if(!Array.isArray(g)||g.length!==2||!g.every(Number.isFinite))return b==='unknown';const n=Math.min(...g);return b===(n<6?'limited':n<8?'moderate':'stronger')});const expected=rs.length?rs.reduce((s,r)=>s+r.forecast.recommendation.winProbability,0)/rs.length:null;const observed=metrics(rs).accuracy;return [b,{count:rs.length,expected,observed,gap:expected===null?null:observed-expected,highConfidenceMisses:rs.filter(r=>r.forecast.recommendation.winProbability>=.7&&!r.result.correct).length}]}));
 const cohorts=Object.fromEntries([...new Set(settled.map(r=>r.forecast.recordingScope||'legacy-top15'))].map(k=>[k,metrics(picks.filter(r=>(r.forecast.recordingScope||'legacy-top15')===k))]));
 const leagueCalibration=Object.fromEntries([...new Set(settled.map(r=>r.forecast.league))].map(k=>[k,calibrationReview(settled.filter(r=>r.forecast.league===k))]));
 return {evidenceBands,ensembleComparison:compareModels(settled,'ensembleShadow'),learningReview:learningReview(settled),h2hComparison:compareModels(settled,'h2hShadow'),cohorts,leagueCalibration,calibrationReview:calibrationReview(settled),comparison:compareModels(settled),diagnostics,settled:settled.length,winners:metrics(picks),qualified:metrics(picks.filter(r=>r.forecast.recommendation.qualifies)),below:metrics(picks.filter(r=>!r.forecast.recommendation.qualifies)),brier:settled.length?settled.reduce((s,r)=>s+r.result.brier,0)/settled.length:null,logLoss:settled.length?settled.reduce((s,r)=>s+r.result.logLoss,0)/settled.length:null,leagues:groups('league'),models:groups('model'),calibration,incorrect:picks.filter(r=>!r.result.correct).slice(0,50).map(r=>({...r,observation:r.result.actual===1?'Match ended in a draw':'Opposing team won'})),recommendation:picks.length<100?'Collect more settled predictions before changing the model.':'Review calibration and validate any changes out of sample.'};
}
