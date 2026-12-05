import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverResults} from '../src/result-recovery.mjs';
import {feedLeagues} from '../src/live.mjs';
test('recovery coalesces requests and bounds distinct provider calls',async()=>{
 const now=Date.parse('2026-12-05T12:00:00Z');
 const league=feedLeagues[0][0];
 const rows=[0,0,1,2,3].map((day,i)=>({id:String(i),providerId:String(i),league,kickoff:new Date(now-(day+1)*86400000).toISOString()}));
 rows.push({...rows[0],id:'unsupported',league:'unknown-test-league'});
 const notes=[],urls=[];
 const ledger={recoveryCandidates:()=>rows,reconcile:()=>0,noteRecovery:(...args)=>notes.push(args)};
 const result=await recoverResults(ledger,now,async url=>{urls.push(url);return new Response(JSON.stringify({events:[]}));});
 assert.equal(urls.length,3);
 assert.equal(result.providerRequests,3);
 assert.equal(result.checked,4);
 assert.equal(result.deferred,1);
 assert.equal(result.unsupported,1);
 assert.equal(result.errors,0);
 assert.equal(notes.length,6);
 assert.ok(notes.some(n=>n[0]==='unsupported'&&n[2]==='unsupported provider'));
});
test('failed shared provider response is retried per record without duplicate requests',async()=>{
 const now=Date.parse('2026-12-05T12:00:00Z'),league=feedLeagues[0][0];
 const rows=[1,2].map(id=>({id:String(id),providerId:String(id),league,kickoff:new Date(now-86400000).toISOString()}));
 let calls=0;const notes=[];
 const result=await recoverResults({recoveryCandidates:()=>rows,reconcile:()=>0,noteRecovery:(...args)=>notes.push(args)},now,async()=>{calls++;return new Response('',{status:503});});
 assert.equal(calls,1);assert.equal(result.errors,2);assert.equal(result.settled,0);assert.equal(notes.length,2);
});

test('provider outage preserves known inactive lifecycle while reporting errors',async()=>{
 const now=Date.parse('2026-12-05T12:00:00Z'),league=feedLeagues[0][0];
 const states=['postponed','rescheduled','suspended',undefined];
 const rows=states.map((recoveryState,i)=>({id:String(i),providerId:String(i),league,kickoff:new Date(now-86400000).toISOString(),recoveryState}));
 const notes=[];
 const result=await recoverResults({recoveryCandidates:()=>rows,reconcile:()=>0,noteRecovery:(...args)=>notes.push(args)},now,async()=>new Response('',{status:503}));
 assert.equal(result.errors,4);assert.equal(result.providerRequests,1);assert.equal(result.settled,0);
 assert.deepEqual(notes.map(n=>n[2]),['postponed','rescheduled','suspended','provider error: HTTP 503']);
});
