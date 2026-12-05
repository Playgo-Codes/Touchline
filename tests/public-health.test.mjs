import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker,{SyncCoordinator} from '../src/service.mjs';
import {taskIds} from '../src/agents.mjs';

function sqlFor(db){
 return {exec(query,...args){
  const statement=db.prepare(query);
  if(/^\s*(SELECT|PRAGMA)\b/i.test(query)){
   const rows=statement.all(...args);
   return {toArray:()=>rows,one:()=>rows[0]};
  }
  return {rowsWritten:Number(statement.run(...args).changes)};
 }};
}

test('public health is routed to the coordinator instead of the Worker instance',async()=>{
 let forwardedPath;
 const env={SYNC_COORDINATOR:{
  idFromName:()=> 'global',
  get:()=>({fetch:async request=>{
   forwardedPath=new URL(typeof request==='string'?request:request.url).pathname;
   return Response.json({state:'ready'});
  }})
 }};
 const response=await worker.fetch(new Request('https://touchline.test/public-health'),env);
 assert.equal(response.status,200);
 assert.equal(forwardedPath,'/public-health');
 assert.deepEqual(await response.json(),{state:'ready'});
});

test('coordinator public health reports agent, rank, and history state',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const storage={sql:sqlFor(db),get:async()=>null,put:async()=>{}};
  const env={LIVE_CACHE:{get:async()=>null}};
  const coordinator=new SyncCoordinator({storage},env);
  const response=await coordinator.fetch(new Request('https://internal/public-health'));
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.agents.total,taskIds.length);
  assert.deepEqual(body.agents.states,{waiting:taskIds.length});
  assert.deepEqual(body.rank,{team:'waiting',player:'waiting',competition:'waiting'});
  assert.ok(body.history.leagues>0);
 }finally{
  db.close();
 }
});
