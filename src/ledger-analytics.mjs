export function confidenceAudit(rows){
 const valid=rows.filter(r=>r.result?.secondary?.state!=='conflict'&&[0,1,2].includes(r.result?.actual)&&Date.parse(r.forecast?.recordedAt)<Date.parse(r.forecast?.kickoff)&&Date.parse(r.result?.settledAt)>=Date.parse(r.forecast?.kickoff)&&Array.isArray(r.forecast?.probs)&&r.forecast.probs.length===3&&r.forecast.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)&&Math.abs(r.forecast.probs.reduce((s,p)=>s+p,0)-1)<1e-6);
 const outcomes=valid.flatMap(r=>{const p=r.forecast.probs,m=Math.max(...p);return p.filter(x=>x===m).length===1?[{p:m,correct:p.indexOf(m)===r.result.actual}]:[]});
 const teams=valid.flatMap(r=>{const p=r.forecast.probs;if(p[0]===p[2])return [];const i=p[0]>p[2]?0:2;return [{p:p[i],correct:i===r.result.actual}];});
 const summarize=xs=>({sample:xs.length,accuracy:xs.length?xs.filter(x=>x.correct).length/xs.length:null,bands:Array.from({length:10},(_,i)=>{const b=xs.filter(x=>Math.min(9,Math.floor(x.p*10))===i),n=b.length,k=b.filter(x=>x.correct).length;return {lower:i/10,sample:n,expected:n?b.reduce((s,x)=>s+x.p,0)/n:null,observed:n?k/n:null,evidence:n>=100?'reviewable':'insufficient'};})});
 return {fullOutcome:summarize(outcomes),highestTeam:summarize(teams),automaticPromotion:false};
}
function binaryHoldout(rows,key){
 const pairs=rows.flatMap(r=>{const p=r.forecast.markets?.[key]?.probability,a=r.result.markets?.[key]?.actual;return Number.isFinite(p)&&p>=0&&p<=1&&typeof a==='boolean'?[{p,a:Number(a),kickoff:Date.parse(r.forecast.kickoff),settled:Date.parse(r.result.settledAt)}]:[]}).sort((a,b)=>a.kickoff-b.kickoff);
 const boundary=pairs[Math.floor(pairs.length*.7)]?.kickoff;
 const train=pairs.filter(x=>x.kickoff<boundary&&x.settled<boundary),hold=pairs.filter(x=>x.kickoff>=boundary);
 const base={training:train.length,holdout:hold.length,automaticPromotion:false,futureHoldoutValidated:false};
 if(train.length<100||hold.length<50)return {...base,state:'collecting'};
 const adjust=(p,t)=>{const q=Math.max(1e-9,Math.min(1-1e-9,p));return 1/(1+Math.exp(-Math.log(q/(1-q))/t));};
 const score=(rs,t)=>{let brier=0,logLoss=0;for(const x of rs){const p=adjust(x.p,t);brier+=(p-x.a)**2;logLoss-=Math.log(Math.max(1e-15,x.a?p:1-p));}return {brier:brier/rs.length,logLoss:logLoss/rs.length};};
 const temperature=[1,.8,.9,1.1,1.2].sort((a,b)=>score(train,a).logLoss-score(train,b).logLoss)[0];
 return {...base,state:'retrospective-review',temperature,baseline:score(hold,1),candidate:score(hold,temperature)};
}
export function binaryMarketDiagnostics(rows){
 const valid=rows.filter(r=>r.result?.secondary?.state!=='conflict'&&Date.parse(r.forecast?.recordedAt)<Date.parse(r.forecast?.kickoff)&&Date.parse(r.result?.settledAt)>=Date.parse(r.forecast?.kickoff));
 const score=(rs,key)=>{
 const pairs=rs.flatMap(r=>{const p=r.forecast.markets?.[key]?.probability,a=r.result.markets?.[key]?.actual;return Number.isFinite(p)&&p>=0&&p<=1&&typeof a==='boolean'?[{p,a:Number(a)}]:[]});
 const n=pairs.length,mean=f=>n?pairs.reduce((s,x)=>s+f(x),0)/n:null;
 return {sample:n,brier:mean(x=>(x.p-x.a)**2),logLoss:mean(x=>-Math.log(Math.max(1e-15,x.a?x.p:1-x.p))),expected:mean(x=>x.p),observed:mean(x=>x.a),calibration:Array.from({length:10},(_,i)=>{const b=pairs.filter(x=>Math.min(9,Math.floor(x.p*10))===i);return {lower:i/10,count:b.length,expected:b.length?b.reduce((s,x)=>s+x.p,0)/b.length:null,observed:b.length?b.reduce((s,x)=>s+x.a,0)/b.length:null}})};
 };
 return Object.fromEntries(['btts','over25'].map(key=>[key,{...score(valid,key),competitions:Object.fromEntries([...new Set(valid.map(r=>r.forecast.league).filter(Boolean))].map(l=>[l,{...score(valid.filter(r=>r.forecast.league===l),key),holdout:binaryHoldout(valid.filter(r=>r.forecast.league===l),key)}])),automaticPromotion:false}]));
}
import {adaptiveEnsembleReview} from './adaptive-ensemble-review.mjs';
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
 const diagnostics={sampleSize:n,minimumSample:100,readyForReview:n>=100,expectedAccuracy:expected,observedAccuracy:observed,calibrationGap:expected===null?null:observed-expected,accuracyInterval95:interval,drawFailures:picks.filter(r=>!r.result.correct&&r.result.actual===1).length,opposingTeamFailures:picks.filter(r=>!r.result.correct&&r.result.actual!==1).length,independentlyVerified:settled.filter(r=>r.result.secondary?.state==='corroborated').length,secondaryCorroborated:settled.filter(r=>r.result.secondary?.state==='corroborated').length,secondaryConflicts:conflicts.length,automaticModelChanges:false};
 const evidenceBands=Object.fromEntries(['limited','moderate','stronger','unknown'].map(b=>{const rs=confidence.filter(r=>{const g=r.forecast.games;if(!Array.isArray(g)||g.length!==2||!g.every(Number.isFinite))return b==='unknown';const n=Math.min(...g);return b===(n<6?'limited':n<8?'moderate':'stronger')});const expected=rs.length?rs.reduce((s,r)=>s+r.forecast.recommendation.winProbability,0)/rs.length:null;const observed=metrics(rs).accuracy;return [b,{count:rs.length,expected,observed,gap:expected===null?null:observed-expected,highConfidenceMisses:rs.filter(r=>r.forecast.recommendation.winProbability>=.7&&!r.result.correct).length}]}));
 const cohorts=Object.fromEntries([...new Set(settled.map(r=>r.forecast.recordingScope||'legacy-top15'))].map(k=>[k,metrics(picks.filter(r=>(r.forecast.recordingScope||'legacy-top15')===k))]));
 const leagueCalibration=Object.fromEntries([...new Set(settled.map(r=>r.forecast.league))].map(k=>[k,calibrationReview(settled.filter(r=>r.forecast.league===k))]));
 const outcomes=settled.filter(r=>Array.isArray(r.forecast.probs)&&r.forecast.probs.length===3&&r.forecast.probs.every(Number.isFinite)&&[0,1,2].includes(r.result.actual));
 const outcomeMetrics=rs=>{const decided=rs.filter(r=>r.forecast.probs.filter(p=>p===Math.max(...r.forecast.probs)).length===1);const correct=decided.filter(r=>r.forecast.probs.indexOf(Math.max(...r.forecast.probs))===r.result.actual).length;return {count:decided.length,correct,incorrect:decided.length-correct,ties:rs.length-decided.length,accuracy:decided.length?correct/decided.length:null}};
 const dayKey=r=>{const t=Date.parse(r.forecast.kickoff);return Number.isFinite(t)?new Date(t+10800000).toISOString().slice(0,10):null};
 const daily=[...new Set(settled.map(dayKey).filter(Boolean))].sort().map(date=>{const rs=picks.filter(r=>dayKey(r)===date),correct=rs.filter(r=>r.result.correct===true).length;return {date,count:rs.length,correct,incorrect:rs.length-correct,accuracy:rs.length?correct/rs.length:null,outcomes:outcomeMetrics(outcomes.filter(r=>dayKey(r)===date))}});
 const failurePatterns={draw:picks.filter(r=>!r.result.correct&&r.result.actual===1).length,opponentWin:picks.filter(r=>!r.result.correct&&r.result.actual!==1).length,highEstimateMisses:picks.filter(r=>!r.result.correct&&r.forecast.recommendation.winProbability>=.8).length,limitedVenueMisses:picks.filter(r=>!r.result.correct&&Array.isArray(r.forecast.games)&&r.forecast.games.length===2&&Math.min(...r.forecast.games)<6).length,scope:'Descriptive observations, overlapping categories; not causal explanations'};
 return {confidenceAudit:confidenceAudit(settled),binaryMarkets:binaryMarketDiagnostics(settled),adaptiveEnsemble:adaptiveEnsembleReview(settled),daily,outcomes:outcomeMetrics(outcomes),failurePatterns,evidenceBands,ensembleComparison:compareModels(settled,'ensembleShadow'),learningReview:learningReview(settled),h2hComparison:compareModels(settled,'h2hShadow'),cohorts,leagueCalibration,calibrationReview:calibrationReview(settled),comparison:compareModels(settled),diagnostics,settled:settled.length,winners:metrics(picks),qualified:metrics(picks.filter(r=>r.forecast.recommendation.qualifies)),below:metrics(picks.filter(r=>!r.forecast.recommendation.qualifies)),brier:settled.length?settled.reduce((s,r)=>s+r.result.brier,0)/settled.length:null,logLoss:settled.length?settled.reduce((s,r)=>s+r.result.logLoss,0)/settled.length:null,leagues:groups('league'),models:groups('model'),calibration,incorrect:picks.filter(r=>!r.result.correct).slice(0,50).map(r=>({...r,observation:r.result.actual===1?'Match ended in a draw':'Opposing team won'})),recommendation:picks.length<100?'Collect more settled predictions before changing the model.':'Review calibration and validate any changes out of sample.'};
}
