import {PredictionLedger} from '../../src/ledger.mjs';
import {runOptimizationCycle} from '../../src/optimization-scheduler.mjs';
export class SchedulerTest {
 constructor(ctx){this.storage=ctx.storage;this.ledger=new PredictionLedger(ctx.storage.sql);}
 async fetch(request){
 const now=Date.parse('2026-12-05T00:00:00Z');
 const path=new URL(request.url).pathname;
 if(path==='/seed'){
 const forecast={id:'fixture-1',league:'Premier League',recordedAt:new Date(now-7200000).toISOString(),kickoff:new Date(now-3600000).toISOString(),probs:[.6,.25,.15]};
 const result={actual:0,settledAt:new Date(now-1000).toISOString(),secondary:{state:'corroborated'}};
 this.ledger.sql.exec('INSERT OR IGNORE INTO predictions (id,kickoff,forecast,result) VALUES (?,?,?,?)',forecast.id,forecast.kickoff,JSON.stringify(forecast),JSON.stringify(result));
 return Response.json(await runOptimizationCycle(this.storage,this.ledger.sql,'a'.repeat(64),now));
 }
 if(path==='/repeat')return Response.json(await runOptimizationCycle(this.storage,this.ledger.sql,'a'.repeat(64),now+1000));
 const health=await this.storage.get('optimization-health');
 return Response.json({health,result:await this.storage.get('optimization-result:'+health?.execution?.id)});
 }
}
export default {fetch(request,env){return env.TEST.get(env.TEST.idFromName('isolated')).fetch(request);}};
