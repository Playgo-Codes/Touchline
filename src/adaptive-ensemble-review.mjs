import {validShadow} from './model-comparison.mjs';
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&Math.abs(p.reduce((a,b)=>a+b,0)-1)<1e-6;
export function adaptiveEnsembleReview(rows){
 const clean=rows.filter(r=>r.result?.secondary?.state!=='conflict'&&[0,1,2].includes(r.result?.actual)&&valid(r.forecast?.probs)&&validShadow(r.forecast?.challenger)&&Date.parse(r.forecast.recordedAt)<Date.parse(r.forecast.kickoff)&&Date.parse(r.result.settledAt)>=Date.parse(r.forecast.kickoff));
 const leagues=Object.fromEntries([...new Set(clean.map(r=>r.forecast.league).filter(Boolean))].map(league=>{
 const sample=clean.filter(r=>r.forecast.league===league).sort((a,b)=>Date.parse(a.forecast.kickoff)-Date.parse(b.forecast.kickoff));
 const boundary=Date.parse(sample[Math.floor(sample.length*.7)]?.forecast.kickoff);
 const train=sample.filter(r=>Date.parse(r.result.settledAt)<boundary),hold=sample.filter(r=>Date.parse(r.forecast.kickoff)>=boundary);
 if(train.length<100||hold.length<50)return [league,{state:'collecting',training:train.length,holdout:hold.length}];
 const score=(rs,w)=>{let logLoss=0,brier=0;for(const r of rs){const p=r.forecast.probs.map((v,i)=>w*v+(1-w)*r.forecast.challenger.probs[i]);logLoss-=Math.log(Math.max(1e-15,p[r.result.actual]));brier+=p.reduce((s,v,i)=>s+(v-Number(i===r.result.actual))**2,0);}return {logLoss:logLoss/rs.length,brier:brier/rs.length};};
 const weight=[1,.9,.8,.7,.6,.5].map(w=>({w,loss:score(train,w).logLoss})).sort((a,b)=>a.loss-b.loss)[0].w;
 return [league,{state:'retrospective-review',training:train.length,holdout:hold.length,championWeight:weight,baseline:score(hold,1),candidate:score(hold,weight)}];
 }));
 return {leagues,automaticPromotion:false,futureHoldoutValidated:false};
}
