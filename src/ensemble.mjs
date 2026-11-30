import {validShadow} from './model-comparison.mjs';
export function ensemble(forecast,shadow,h2h){
 if(!validShadow(shadow)||!Array.isArray(forecast.probs)||forecast.probs.length!==3||!forecast.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)||Math.abs(forecast.probs.reduce((a,b)=>a+b,0)-1)>1e-6)return null;
 const useH2H=h2h?.model==='h2h-shadow-v1'&&validShadow({...h2h,model:'venue-form-challenger-v1'});
 const probs=forecast.probs.map((p,i)=>.6*p+(useH2H?.25:.4)*shadow.probs[i]+(useH2H?.15*h2h.probs[i]:0));
 const i=probs[0]>probs[2]?0:probs[2]>probs[0]?2:null;
 return {model:'ensemble-shadow-v1',mode:'shadow',probs,recommendation:{team:i===null?null:i===0?forecast.home:forecast.away,winProbability:i===null?Math.max(probs[0],probs[2]):probs[i],qualifies:i!==null&&probs[i]>=.5&&probs[i]>probs[1]},components:useH2H?3:2};
}
