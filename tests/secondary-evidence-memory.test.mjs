import test from 'node:test';
import assert from 'node:assert/strict';
import {rememberSecondaryEvidence} from '../src/secondary-evidence-memory.mjs';
const match={league:'Premier League',providerId:'1',home:'A',away:'B',kickoff:'2026-12-01T12:00:00.000Z'};
const evidence={...match,state:'candidate',secondaryId:'2',score:[1,0],regulationFinal:true};
const storage=()=>{const m=new Map();return {get:async k=>m.get(k),put:async(k,v)=>m.set(k,v)}};
test('reject mismatched identity and invalid score',async()=>{const s=storage();for(const e of [{...evidence,home:'C'},{...evidence,score:[null,0]},{...evidence,regulationFinal:false}])assert.equal((await rememberSecondaryEvidence(s,match,e)).state,'rejected');});
test('persist mapping and quarantine changed score permanently',async()=>{const s=storage();assert.equal((await rememberSecondaryEvidence(s,match,evidence)).state,'candidate');assert.equal((await rememberSecondaryEvidence(s,match,{...evidence,score:[2,0]})).state,'conflict');assert.equal((await rememberSecondaryEvidence(s,match,evidence)).state,'conflict');});
test('quarantine changed secondary identity',async()=>{const s=storage();await rememberSecondaryEvidence(s,match,evidence);assert.equal((await rememberSecondaryEvidence(s,match,{...evidence,secondaryId:'3'})).state,'conflict');});

test('reverse identity collision quarantines both primary records',async()=>{const s=storage();await rememberSecondaryEvidence(s,match,evidence);assert.equal((await rememberSecondaryEvidence(s,{...match,providerId:'99'},evidence)).state,'conflict');assert.equal((await rememberSecondaryEvidence(s,match,evidence)).state,'conflict');});
test('uses storage transaction when available',async()=>{const s=storage();let calls=0;s.transaction=async fn=>{calls++;return fn(s);};await rememberSecondaryEvidence(s,match,evidence);assert.equal(calls,1);});
