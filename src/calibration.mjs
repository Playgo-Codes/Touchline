export function calibrationReview(rows){
 const clean=rows.filter(r=>r.result?.secondary?.state!=='conflict'&&Number.isFinite(Date.parse(r.forecast?.kickoff))&&Number.isFinite(Date.parse(r.forecast?.recordedAt))&&Date.parse(r.forecast.recordedAt)<Date.parse(r.forecast.kickoff)&&Number.isFinite(Date.parse(r.result?.settledAt))&&Date.parse(r.result.settledAt)>=Date.parse(r.forecast.kickoff)&&[0,1,2].includes(r.result?.actual)&&Array.isArray(r.forecast?.probs)&&r.forecast.probs.length===3&&r.forecast.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)&&Math.abs(r.forecast.probs.reduce((a,b)=>a+b,0)-1)<1e-6).sort((a,b)=>Date.parse(a.forecast.kickoff)-Date.parse(b.forecast.kickoff));
 if(clean.length<100)return {state:'collecting',sample:clean.length,minimum:100,automaticPromotion:false};
 const split=clean[Math.floor(clean.length*.7)].forecast.kickoff,train=clean.filter(r=>Date.parse(r.forecast.kickoff)<Date.parse(split)&&Date.parse(r.result.settledAt)<Date.parse(split)),hold=clean.filter(r=>Date.parse(r.forecast.kickoff)>=Date.parse(split));
 if(train.length<50||hold.length<20)return {state:'insufficient-separated-sample',training:train.length,holdout:hold.length,automaticPromotion:false};
 const transform=(p,t)=>{const q=p.map(v=>Math.pow(v,1/t)),s=q.reduce((a,b)=>a+b,0);return q.map(v=>v/s)};
 const loss=(rs,t)=>rs.reduce((s,r)=>s-Math.log(Math.max(1e-15,transform(r.forecast.probs,t)[r.result.actual])),0)/rs.length;
 const temperature=[1,.8,.9,1.1,1.2].sort((a,b)=>loss(train,a)-loss(train,b))[0];
 return {state:'review',training:train.length,holdout:hold.length,temperature,baselineLogLoss:loss(hold,1),candidateLogLoss:loss(hold,temperature),scope:'Retrospective chronological calibration; prospective validation required',futureHoldoutValidated:false,automaticPromotion:false};
}
