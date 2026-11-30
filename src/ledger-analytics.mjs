export function summarize(rows){
 const settled=rows.filter(r=>r.result);
 const picks=settled.filter(r=>r.forecast.recommendation?.team);
 const metrics=rs=>({count:rs.length,accuracy:rs.length?rs.filter(r=>r.result.correct).length/rs.length:null});
 const groups=key=>Object.fromEntries([...new Set(picks.map(r=>r.forecast[key]))].map(k=>[k,metrics(picks.filter(r=>r.forecast[key]===k))]));
 const calibration=Array.from({length:10},(_,i)=>{const rs=picks.filter(r=>Math.min(9,Math.floor(r.forecast.recommendation.winProbability*10))===i);return {lower:i/10,count:rs.length,predicted:rs.length?rs.reduce((s,r)=>s+r.forecast.recommendation.winProbability,0)/rs.length:null,observed:metrics(rs).accuracy}});
 return {settled:settled.length,winners:metrics(picks),qualified:metrics(picks.filter(r=>r.forecast.recommendation.qualifies)),below:metrics(picks.filter(r=>!r.forecast.recommendation.qualifies)),brier:settled.length?settled.reduce((s,r)=>s+r.result.brier,0)/settled.length:null,logLoss:settled.length?settled.reduce((s,r)=>s+r.result.logLoss,0)/settled.length:null,leagues:groups('league'),models:groups('model'),calibration,incorrect:picks.filter(r=>!r.result.correct).slice(0,50).map(r=>({...r,observation:r.result.actual===1?'Match ended in a draw':'Opposing team won'})),recommendation:picks.length<100?'Collect more settled predictions before changing the model.':'Review calibration and validate any changes out of sample.'};
}
