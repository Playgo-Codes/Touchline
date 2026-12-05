import test from 'node:test';
import assert from 'node:assert/strict';
import {forwardPublicHealth,publicHealthReport} from '../src/public-health.mjs';
import {taskIds} from '../src/agents.mjs';

test('public health forwarding targets the coordinator endpoint',async()=>{
 let forwardedPath;
 const expected=Response.json({state:'ready'});
 const env={SYNC_COORDINATOR:{
  idFromName:()=> 'global',
  get:()=>({fetch:async request=>{
   forwardedPath=new URL(typeof request==='string'?request:request.url).pathname;
   return expected;
  }})
 }};
 const response=await forwardPublicHealth(env);
 assert.strictEqual(response,expected);
 assert.equal(forwardedPath,'/public-health');
});

test('public health reports stored agent, ranking, and history state',async()=>{
 const storage={get:async key=>key==='agent:live'?{state:'completed'}:key==='rank-monitor'?{state:'healthy'}:null};
 const env={LIVE_CACHE:{get:async()=>null}};
 const response=await publicHealthReport(storage,env);
 assert.equal(response.status,200);
 const body=await response.json();
 assert.equal(body.agents.total,taskIds.length);
 assert.deepEqual(body.agents.states,{completed:1,waiting:taskIds.length-1});
 assert.deepEqual(body.rank,{team:'healthy',player:'waiting',competition:'waiting'});
 assert.ok(body.history.leagues>0);
});
