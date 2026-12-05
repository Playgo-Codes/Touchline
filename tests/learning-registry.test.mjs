import test from 'node:test';
import assert from 'node:assert/strict';
import {readLearningRegistry,registerDiscoveries} from '../src/learning-registry.mjs';
test('new discoveries remain candidates and duplicate registration is idempotent',async()=>{
 const map=new Map(),storage={get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)};
 const initial=await readLearningRegistry(storage);
 const candidate={code:'test.99',name:'Test League',provider:'ESPN'};
 assert.equal((await registerDiscoveries(storage,[candidate,candidate])).added,1);
 assert.equal((await registerDiscoveries(storage,[candidate])).added,0);
 const result=await readLearningRegistry(storage);
 assert.equal(result.competitions.length,initial.competitions.length+1);
 assert.equal(result.competitions.find(x=>x.code===candidate.code).state,'candidate');
});
