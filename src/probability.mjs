export function probabilityForecast(home,away,estimate){
 if(!estimate)return null;
 const {homeGoals:h,awayGoals:a}=estimate;
 if(![h,a].every(x=>Number.isFinite(x)&&x>=0&&x<=30))throw Error('Invalid scoring rates');
 const poisson=r=>{const p=[Math.exp(-r)];for(let i=1;i<120;i++){p.push(p[i-1]*r/i);if(i>r&&p[i]<1e-16)break;}const sum=p.reduce((s,x)=>s+x,0);return p.map(x=>x/sum)};
 const H=poisson(h),A=poisson(a),p=[0,0,0],over=[0,0,0];let btts=0,exactProbability=-1,exactScore=[0,0];
 H.forEach((x,i)=>A.forEach((y,j)=>{const q=x*y;p[i>j?0:i===j?1:2]+=q;if(i&&j)btts+=q;for(let k=0;k<3;k++)if(i+j>k+1)over[k]+=q;if(q>exactProbability){exactProbability=q;exactScore=[i,j]}}));
 const sum=p.reduce((s,x)=>s+x,0);const probs=p.map(x=>x/sum);
 const raw=probs.map(x=>100*x),display=raw.map(Math.floor),order=[0,1,2].sort((i,j)=>(raw[j]-display[j])-(raw[i]-display[i]));const missing=100-display.reduce((s,x)=>s+x,0);for(let i=0;i<missing;i++)display[order[i]]++;
 const tied=Math.abs(probs[0]-probs[2])<1e-10,idx=probs[0]>probs[2]?0:2;
 const team=tied?null:idx===0?home:away;
 const winProbability=Math.max(probs[0],probs[2]);
 return {probs,display,homeGoals:h,awayGoals:a,btts,over15:over[0],over25:over[1],over35:over[2],exactScore:exactScore.join('-'),exactProbability,recommendation:{team,winProbability,qualifies:!tied&&winProbability>=0.5&&winProbability>probs[1],drawMostLikely:probs[1]>=winProbability},model:estimate.model||'poisson'};
}
