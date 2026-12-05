import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileResearchQueue,executeResearchTask} from '../src/optimization-queue.mjs';
import {researchHandlers} from '../src/optimization-handlers.mjs';
test('research queue persists diagnostic output across handler recreation',async()=>{
 const data=new Map(),storage=()=>({get:async k=>structuredClone(data.get(k)),put:async(k,v)=>data.set(k,structuredClone(v))});
 const league='Premier League',now=Date.parse('2026-01-01T00:00:00Z'),id=JSON.stringify([league,'collect-evidence']);
 const review={recommendations:[{league,sample:0}]};
 await reconcileResearchQueue(storage(),[{league,task:'collect-evidence',sample:0}],now);
 const execution=await executeResearchTask(storage(),researchHandlers(storage(),[],review,undefined,'a'.repeat(64)),now);
 assert.equal(execution.state,'completed');
 const result=await storage().get('optimization-result:'+id);
 assert.equal(result.evidence.shortfall,100);
 assert.equal(result.automaticPromotion,false);
 assert.equal((await executeResearchTask(storage(),researchHandlers(storage(),[],review),now+1000)).state,'idle');
});
