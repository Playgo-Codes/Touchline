import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileResearchQueue,executeResearchTask} from '../src/optimization-queue.mjs';
const store=()=>{const m=new Map();return {get:async k=>structuredClone(m.get(k)),put:async(k,v)=>m.set(k,structuredClone(v))};};
const tasks=[{league:'A',task:'monitor',sample:100}];
test('daily recurrence survives repeated reconciliation',async()=>{const s=store();await reconcileResearchQueue(s,tasks,0);await executeResearchTask(s,{monitor:async()=>{}},0);await reconcileResearchQueue(s,tasks,3600000);const q=await reconcileResearchQueue(s,tasks,86400000);assert.equal(q.tasks[0].state,'pending');assert.equal(q.tasks[0].attempts,0);});
test('expired final attempt becomes failed',async()=>{const s=store();const q=await reconcileResearchQueue(s,tasks,0);Object.assign(q.tasks[0],{state:'running',attempts:3,leaseUntil:300000});await s.put('optimization-queue:v1',q);await executeResearchTask(s,{},300000);assert.equal((await s.get('optimization-queue:v1')).tasks[0].state,'failed');});
test('retry backoff and deduplication',async()=>{const s=store();const q=await reconcileResearchQueue(s,[...tasks,...tasks],0);assert.equal(q.tasks.length,1);assert.equal((await executeResearchTask(s,{monitor:async()=>{throw Error('test');}},0)).state,'retry');assert.equal((await executeResearchTask(s,{monitor:async()=>{}},59999)).state,'idle');assert.equal((await executeResearchTask(s,{monitor:async()=>{}},60000)).state,'completed');});
