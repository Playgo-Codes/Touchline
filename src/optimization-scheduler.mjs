import {researchHandlers} from './optimization-handlers.mjs';
import {reconcileResearchQueue,executeResearchTask} from './optimization-queue.mjs';
import {learningReview} from './learning-review.mjs';
export async function runOptimizationCycle(storage,sql,modelCompatibilityFingerprint,now=Date.now()){
 try{
  const previous=await storage.get('optimization-health');
  if(previous&&now-Date.parse(previous.checkedAt)<900000)return {state:'not-due'};
  const rows=sql.exec('SELECT forecast,result FROM predictions WHERE result IS NOT NULL ORDER BY kickoff DESC LIMIT 2000').toArray().map(r=>({forecast:JSON.parse(r.forecast),result:JSON.parse(r.result)})).filter(r=>Date.parse(r.forecast?.recordedAt)<Date.parse(r.forecast?.kickoff)&&Date.parse(r.result?.settledAt)>=Date.parse(r.forecast?.kickoff));
  const review=learningReview(rows);
  await reconcileResearchQueue(storage,review.optimization.queue,now);
  const execution=await executeResearchTask(storage,researchHandlers(storage,rows,review,async candidate=>sql.exec("SELECT forecast,result FROM predictions WHERE result IS NOT NULL AND kickoff>=? AND json_extract(forecast,'$.prospectiveShadow.candidateId')=? ORDER BY kickoff",candidate.frozenAt,candidate.id).toArray().map(r=>({forecast:JSON.parse(r.forecast),result:JSON.parse(r.result)})),modelCompatibilityFingerprint),now);
  const health={checkedAt:new Date(now).toISOString(),execution,scope:'Diagnostic only',automaticPromotion:false};
  await storage.put('optimization-health',health);return health;
 }catch(error){const health={checkedAt:new Date(now).toISOString(),state:'failed',error:String(error?.message||error).slice(0,160),automaticPromotion:false};await storage.put('optimization-health',health);return health;}
}
