import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentRegistry} from '../src/agents.mjs';
test('hard failures back off, persist across restart, and recover automatically',async()=>{
 let now=Date.UTC(2026,11,5);const map=new Map();
 const storage={get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)};
 let registry=new AgentRegistry(storage,()=>now);
 const fail=async()=>({state:'failed',failureReason:'HTTP 503'});
 await registry.run('news',fail);await registry.run('news',fail);
 assert.equal(map.get('agent:news').hardFailures,2);
 assert.equal(Date.parse(map.get('agent:news').retryAt),now+120000);
 registry=new AgentRegistry(storage,()=>now);
 let called=0;
 const success=async()=>{called++;return {state:'completed',processedCount:1}};
 assert.equal((await registry.run('news',success)).state,'skipped');
 assert.equal(called,0);assert.equal(map.get('agent:news').healthState,'degraded');now+=120000;
 await registry.run('news',success);
 assert.equal(called,1);assert.equal(map.get('agent:news').hardFailures,0);
 assert.equal(map.get('agent:news').retryAt,null);
 assert.equal(map.get('agent:news').recoveryMemory.recoveredIncidents,1);
});
test('degraded work does not escalate hard failure backoff',async()=>{
 const map=new Map();const registry=new AgentRegistry({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)},()=>Date.UTC(2026,11,5));
 for(let i=0;i<4;i++)await registry.run('news',async()=>({state:'degraded',failureReason:'missing evidence'}));
 await registry.run('news',async()=>({state:'failed',failureReason:'HTTP 503'}));
 assert.equal(map.get('agent:news').hardFailures,1);
 assert.equal(map.get('agent:news').consecutiveFailures,5);
});

test('agent supplied schedule cannot bypass backoff deadline',async()=>{const now=Date.UTC(2026,11,5),map=new Map();const registry=new AgentRegistry({get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)},()=>now);const fail=async()=>({state:'failed',nextScheduledAt:new Date(now+1000).toISOString()});await registry.run('news',fail);await registry.run('news',fail);assert.equal(Date.parse(map.get('agent:news').nextScheduledAt),now+120000);});
