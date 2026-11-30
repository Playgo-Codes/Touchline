const ratio=(n,d)=>d?n/d:null;
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&Math.abs(p.reduce((a,b)=>a+b,0)-1)<1e-8;
function score(rows,key){
 let correct=0,brier=0,loss=0;
 for(const r of rows){
  const p=r[key],max=Math.max(...p);
  if(p.filter(x=>Math.abs(x-max)<1e-10).length===1&&Math.abs(p[r.actual]-max)<1e-10)correct++;
  brier+=p.reduce((s,x,i)=>s+(x-Number(i===r.actual))**2,0);
  loss-=Math.log(Math.max(1e-15,p[r.actual]));
 }
 return {count:rows.length,accuracy:ratio(correct,rows.length),correct,brier:ratio(brier,rows.length),logLoss:ratio(loss,rows.length)};
}
function summary(rows){
 const model=score(rows,'probs'),baseline=score(rows,'baseline');
 const recommended=rows.filter(r=>r.recommendation.team===r.home||r.recommendation.team===r.away);
 const winner=rs=>({count:rs.length,accuracy:ratio(rs.filter(r=>r.actual===(r.recommendation.team===r.home?0:2)).length,rs.length)});
 const qualified=recommended.filter(r=>r.recommendation.qualifies);
 return {model,baseline,logLossImprovement:rows.length?baseline.logLoss-model.logLoss:null,winners:winner(recommended),qualified:winner(qualified),belowThreshold:winner(recommended.filter(r=>!r.recommendation.qualifies&&r.recommendation.winProbability<0.5)),exactScoreAccuracy:ratio(rows.filter(r=>r.exactScore===r.actualScore).length,rows.length),bttsAccuracy:ratio(rows.filter(r=>(r.btts>=0.5)===r.actualBTTS).length,rows.length),outcomes:['home','draw','away'].map((outcome,i)=>({outcome,...score(rows.filter(r=>r.actual===i),'probs')}))};
}
export function evaluateBacktest(report){
 const rows=report.predictions;
 if(!Array.isArray(rows)||report.evaluated!==rows.length||report.total!==report.evaluated+report.skipped)throw Error('Invalid backtest report');
 for(const r of rows)if(!valid(r.probs)||!valid(r.baseline)||![0,1,2].includes(r.actual)||!r.recommendation||!Number.isFinite(r.btts)||r.btts<0||r.btts>1||typeof r.actualBTTS!=='boolean')throw Error('Invalid prediction');
 const leagues=[...new Set(rows.map(r=>r.league))].sort().map(league=>({league,...summary(rows.filter(r=>r.league===league))}));
 return {method:report.method,total:report.total,evaluated:rows.length,skipped:report.skipped,coverage:ratio(rows.length,report.total),overall:summary(rows),leagues};
}
