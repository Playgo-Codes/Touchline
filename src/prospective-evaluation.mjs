import {RECOMMENDATION_THRESHOLDS} from './recommendation-engine.mjs';
import {timeBlockInterval} from './time-block.mjs';
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&Math.abs(p.reduce((a,b)=>a+b,0)-1)<1e-6;
export function evaluateProspective(rows,candidate){
 const seen=new Set(),frozen=Date.parse(candidate?.frozenAt);
 const paired=rows.filter(r=>{const f=r.forecast,s=f?.prospectiveShadow,k=Date.parse(f?.kickoff),t=Date.parse(s?.recordedAt),recorded=Date.parse(f?.recordedAt);
 if(!/^[a-f0-9]{64}$/.test(candidate?.modelCompatibilityFingerprint??'')||f?.modelCompatibilityFingerprint!==candidate.modelCompatibilityFingerprint||s?.modelCompatibilityFingerprint!==candidate.modelCompatibilityFingerprint||!candidate?.id||!f?.id||seen.has(f.id)||f.retroactive||f.forecastStatus==='experimental'||f.league!==candidate.league||f.model!==candidate.championModel||s?.candidateId!==candidate.id||s.mode!=='prospective-shadow'||!(frozen<=recorded&&recorded<=t&&t<k&&k<=Date.parse(r.result?.settledAt))||r.result?.secondary?.state!=='corroborated'||![0,1,2].includes(r.result.actual)||!valid(f.probs)||!valid(s.probs))return false;
 seen.add(f.id);return true;});
 const n=paired.length;
 const loss=(p,a)=>-Math.log(Math.max(1e-15,p[a]));
 const score=key=>{let correct=0,logLoss=0,brier=0;for(const r of paired){const p=key==='champion'?r.forecast.probs:r.forecast.prospectiveShadow.probs,a=r.result.actual;correct+=Number(p[a]===Math.max(...p)&&p.filter(x=>x===p[a]).length===1);logLoss+=loss(p,a);brier+=p.reduce((s,x,i)=>s+(x-Number(i===a))**2,0);}return {correct,accuracy:n?correct/n:null,logLoss:n?logLoss/n:null,brier:n?brier/n:null};};
 const champion=score('champion'),challenger=score('candidate'),interval=timeBlockInterval(paired.map(r=>({kickoff:r.forecast.kickoff,gain:loss(r.forecast.probs,r.result.actual)-loss(r.forecast.prospectiveShadow.probs,r.result.actual)})));
 const relativeGain=champion.logLoss>0?(champion.logLoss-challenger.logLoss)/champion.logLoss:null;
 const threshold=RECOMMENDATION_THRESHOLDS.competition[candidate?.league]??RECOMMENDATION_THRESHOLDS.global;
 const picks=key=>{let count=0,wins=0;for(const r of paired){const p=key==='champion'?r.forecast.probs:r.forecast.prospectiveShadow.probs,i=p[0]>p[2]?0:2;if(p[i]<threshold||p[i]-p[1]<RECOMMENDATION_THRESHOLDS.drawMargin||p[i]<=p[1]||p[0]===p[2])continue;count++;wins+=Number(i===r.result.actual);}return {count,wins,accuracy:count?wins/count:null,coverage:n?count/n:null};};
 const recommendations={champion:picks('champion'),candidate:picks('candidate'),threshold,scope:'Probability-only matched-cohort proxy; not full production recommendation policy'};
 const policyRows=paired.filter(r=>typeof r.forecast.recommendation?.qualifies==='boolean'&&typeof r.forecast.prospectiveShadow.recommendation?.recommendedPick==='boolean');
 const policyScore=key=>{let count=0,wins=0;for(const r of policyRows){const f=r.forecast,p=key==='champion'?f.recommendation:f.prospectiveShadow.recommendation;if(!(key==='champion'?p.qualifies:p.recommendedPick))continue;count++;wins+=Number(r.result.actual!==1&&p.team===(r.result.actual===0?f.home:f.away));}return {count,wins,accuracy:count?wins/count:null,coverage:policyRows.length?count/policyRows.length:null};};
 const policyRecommendations={paired:policyRows.length,champion:policyScore('champion'),candidate:policyScore('candidate'),scope:'Recorded pre-match policy decisions; shared champion evidence context'};
 const statisticalGate=n>=1000&&relativeGain>=.02&&challenger.brier<champion.brier&&interval.lower95>0;
 return {candidateId:candidate?.id??null,paired:n,champion,challenger,recommendations,policyRecommendations,relativeGain,interval,statisticalGate,state:statisticalGate?'statistical-review-required':n<1000?'collecting':'retain-champion',futureHoldoutValidated:false,automaticPromotion:false};
}
