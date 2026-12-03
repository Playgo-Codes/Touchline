const avg=(a)=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const top=p=>p.indexOf(Math.max(...p));
export function metrics(rows,field='probs'){
 return {count:rows.length,accuracy:avg(rows.map(r=>Number(top(r[field])===r.actual))),brier:avg(rows.map(r=>r[field].reduce((s,p,i)=>s+(p-Number(i===r.actual))**2,0))),logLoss:avg(rows.map(r=>-Math.log(Math.max(1e-15,r[field][r.actual]))))};
}
export function calibration(rows){
 return [0,1,2].map(outcome=>({outcome,bins:Array.from({length:10},(_,i)=>{
 const selected=rows.filter(r=>Math.min(9,Math.floor(r.probs[outcome]*10))===i);
 return {lower:i/10,upper:(i+1)/10,count:selected.length,predicted:avg(selected.map(r=>r.probs[outcome])),observed:avg(selected.map(r=>Number(r.actual===outcome)))};
 })}));
}
export function evaluate(report){
 const rows=report.predictions;
 const winners=rows.filter(r=>r.recommendation.team);
 const qualified=winners.filter(r=>r.recommendation.qualifies);
 const below=winners.filter(r=>!r.recommendation.qualifies);
 const win=r=>Number(r.actual===(r.recommendation.team===r.home?0:2));
 const model=metrics(rows),baseline=metrics(rows,'baseline');
 const poissonEvaluation=report.models?.poisson,baselineEvaluation=report.models?.baseline;
 const modelLabels={dixonColes:'Dixon-Coles (shadow)',elo:'Elo (shadow)',recency:'Recency form (shadow)',headToHead:'Head-to-head (shadow)',ensemble:'Ensemble (shadow)'};
 const candidateStrategies=Object.entries(report.models||{}).filter(([name])=>Object.hasOwn(modelLabels,name)).map(([name,value])=>({name:modelLabels[name],accuracy:value.accuracy,brier:value.brier,logLoss:value.logLoss,sampleSize:value.sampleSize,coverage:value.coverage,baselineAccuracy:value.baselineAccuracy,calibrationError:value.calibrationError,modelEnabled:false}));
 const recommendations=[];
 if(rows.length<100)recommendations.push('Expand historical sample before selecting or tuning a model.');
 if(rows.length&&model.logLoss>=baseline.logLoss)recommendations.push('Model does not beat the historical frequency baseline on log loss; investigate before promotion.');
 if(qualified.length<30)recommendations.push('Qualified winner sample is too small for a reliable threshold assessment.');
 if(!recommendations.length)recommendations.push('Retain current model pending independent out-of-sample validation.');
 return {h2hComparison:report.h2hComparison||null,comparison:report.comparison||null,method:'Strict prior-date walk-forward; same-day results excluded',total:report.total,evaluated:rows.length,skipped:report.skipped,coverage:report.total?rows.length/report.total:0,model,baseline,models:report.models||null,competitionModels:report.competitionModels||null,strategies:[{name:'Venue Poisson',...model,sampleSize:poissonEvaluation?.sampleSize??rows.length,coverage:poissonEvaluation?.coverage??(report.total?rows.length/report.total:0),baselineAccuracy:poissonEvaluation?.baselineAccuracy??baseline.accuracy,calibrationError:poissonEvaluation?.calibrationError??null},{name:'Competition frequency baseline',...baseline,sampleSize:baselineEvaluation?.sampleSize??rows.length,coverage:baselineEvaluation?.coverage??(report.total?rows.length/report.total:0),baselineAccuracy:baselineEvaluation?.baselineAccuracy??baseline.accuracy,calibrationError:baselineEvaluation?.calibrationError??null},...candidateStrategies],winner:{count:winners.length,accuracy:avg(winners.map(win))},qualified:{count:qualified.length,accuracy:avg(qualified.map(win))},below:{count:below.length,accuracy:avg(below.map(win))},exactScoreAccuracy:avg((()=>{const xs=rows.filter(r=>r.exactScore!=null&&r.actualScore!=null);return xs.map(r=>Number(r.exactScore===r.actualScore))})()),bttsAccuracy:avg((()=>{const xs=rows.filter(r=>Number.isFinite(r.btts)&&typeof r.actualBTTS==='boolean');return xs.map(r=>Number((r.btts>=.5)===r.actualBTTS))})()),calibration:calibration(rows),recommendations};
}
