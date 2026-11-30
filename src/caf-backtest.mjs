import {cafProbabilities} from './caf-model.mjs';
export function backtestCAF(league,history){
 const rows=(history?.matches||[]).filter(r=>r.league===league&&Number.isFinite(Date.parse(r.date))&&Number.isInteger(r.homeGoals)&&Number.isInteger(r.awayGoals)&&r.homeGoals>=0&&r.awayGoals>=0).sort((a,b)=>a.date.localeCompare(b.date));
 let evaluated=0,correct=0,brier=0,logLoss=0,baselineBrier=0,baselineLogLoss=0,qualified=0,qualifiedCorrect=0;
 const bins=Array.from({length:10},()=>({count:0,probabilitySum:0,correct:0}));
 for(const r of rows.slice(-200)){
 const now=Date.parse(r.date),prior=rows.filter(x=>x.date<r.date);
 const p=cafProbabilities({league,home:r.home,away:r.away,status:'upcoming',kickoff:new Date(now+3600000).toISOString()},{league,matches:prior,retrievedAt:new Date(now).toISOString()},now);
 if(!p)continue;
 const actual=r.homeGoals>r.awayGoals?0:r.homeGoals===r.awayGoals?1:2;
 const counts=[1,1,1];for(const x of prior)counts[x.homeGoals>x.awayGoals?0:x.homeGoals===x.awayGoals?1:2]++;
 const base=counts.map(n=>n/(prior.length+3)),idx=p.probs.indexOf(Math.max(...p.probs));
 evaluated++;correct+=Number(idx===actual);
 brier+=p.probs.reduce((s,v,i)=>s+(v-Number(i===actual))**2,0);
 baselineBrier+=base.reduce((s,v,i)=>s+(v-Number(i===actual))**2,0);
 logLoss-=Math.log(Math.max(1e-15,p.probs[actual]));baselineLogLoss-=Math.log(base[actual]);
 const win=p.recommendation.winProbability;if(p.recommendation.team&&win>=.5&&win>p.probs[1]){qualified++;qualifiedCorrect+=Number((p.recommendation.team===r.home?0:2)===actual)}
 const bin=bins[Math.min(9,Math.floor(p.probs[idx]*10))];bin.count++;bin.probabilitySum+=p.probs[idx];bin.correct+=Number(idx===actual);
 }
 const avg=n=>evaluated?n/evaluated:null;
 return {league,mode:'retrospective-shadow',available:rows.length,evaluated,accuracy:avg(correct),brier:avg(brier),logLoss:avg(logLoss),baselineBrier:avg(baselineBrier),baselineLogLoss:avg(baselineLogLoss),qualified,qualifiedAccuracy:qualified?qualifiedCorrect/qualified:null,calibration:bins.map((b,i)=>({lower:i/10,count:b.count,meanProbability:b.count?b.probabilitySum/b.count:null,accuracy:b.count?b.correct/b.count:null})),reviewEligible:evaluated>=100&&brier<baselineBrier&&logLoss<baselineLogLoss,modelEnabled:false};
}

const cups=['CAF Champions League','CAF Confederation Cup','Africa Cup of Nations'];
export async function syncCAFBacktest(env,now=Date.now()){
 const slot=Math.floor(now/60000);if(slot%15!==1)return {state:'waiting'};
 const league=cups[Math.floor(slot/15)%cups.length],key='caf-backtest:'+league;
 const history=await env.LIVE_CACHE.get('expanded-history:'+league,'json');
 if(!history?.matches?.length)return {state:'waiting'};
 const previous=await env.LIVE_CACHE.get(key,'json');
 if(previous&&now-Date.parse(previous.checkedAt)<86400000)return {state:'cached'};
 const result={...backtestCAF(league,history),checkedAt:new Date(now).toISOString(),historyRetrievedAt:history.retrievedAt};
 await env.LIVE_CACHE.put(key,JSON.stringify(result),{expirationTtl:604800});
 return {state:'completed',processedCount:result.evaluated};
}
export async function cafBacktestHealth(env){return Promise.all(cups.map(async league=>await env.LIVE_CACHE.get('caf-backtest:'+league,'json').catch(()=>null)||{league,mode:'retrospective-shadow',evaluated:0,accuracy:null,modelEnabled:false}));}
