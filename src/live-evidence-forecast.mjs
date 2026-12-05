// Experimental regulation-time forecast; never a pre-match ledger record.
export function liveEvidenceForecast(match,now=Date.now()){
 if(match?.status!=='live'||match.stale||!Array.isArray(match.score)||match.score.length!==2||!match.score.every(n=>Number.isSafeInteger(n)&&n>=0)||!Number.isFinite(match.minute)||match.minute<0||match.minute>=90)return null;
 const remaining=(90-match.minute)/90;
 const poisson=(lambda)=>{const p=[Math.exp(-lambda)];for(let i=1;i<16;i++)p.push(p[i-1]*lambda/i);return p;};
 const h=poisson(1.45*remaining),a=poisson(1.15*remaining),p=[0,0,0];
 for(let i=0;i<h.length;i++)for(let j=0;j<a.length;j++){const d=match.score[0]+i-match.score[1]-j;p[d>0?0:d===0?1:2]+=h[i]*a[j];}
 const sum=p.reduce((x,y)=>x+y,0),probs=p.map(x=>x/sum);
 const best=probs.indexOf(Math.max(...probs));
 return {probs,team:[match.home,'Draw',match.away][best],probability:probs[best],model:'live-score-prior-v1',experimental:true,verified:false,observedMinute:match.minute,observedScore:[...match.score],generatedAt:new Date(now).toISOString()};
}
