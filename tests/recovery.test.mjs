import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverResults} from '../src/result-recovery.mjs';
const now=Date.UTC(2026,11,5);
const p={id:'test',league:'La Liga',providerId:'123',home:'A',away:'B',kickoff:'2026-12-04T19:00:00.000Z'};
function fake(){const notes=[];return {notes,recoveryCandidates:()=>[p],reconcile:()=>0,noteRecovery:(...args)=>notes.push(args)}}
test('recovery records provider failure without settlement',async()=>{const l=fake();const r=await recoverResults(l,now,async()=>new Response('',{status:503}));assert.equal(r.errors,1);assert.equal(r.settled,0);assert.equal(l.notes.length,1);assert.equal(l.notes[0][0],'test');assert.equal(l.notes[0][1],now);assert.match(l.notes[0][2],/^provider error: HTTP 503$/)});
test('recovery queries a 3-day window and records missing match',async()=>{const l=fake();const r=await recoverResults(l,now,async url=>{assert.match(url,/dates=20261203-20261205/);return Response.json({events:[]})});assert.equal(r.checked,1);assert.equal(r.settled,0);assert.deepEqual(l.notes,[['test',now,'not found']])});
test('provider 403, 429, 500, and 503 responses are reported without settlement',async()=>{for(const status of [403,429,500,503]){const l=fake();const r=await recoverResults(l,now,async()=>new Response('',{status}));assert.equal(r.errors,1);assert.equal(r.settled,0);assert.match(l.notes[0][2],new RegExp('HTTP '+status));}});
test('invalid provider JSON and network failures remain retryable errors',async()=>{for(const fetcher of [async()=>new Response('{invalid',{status:200}),async()=>{throw new Error('network timeout')}]){const l=fake();const r=await recoverResults(l,now,fetcher);assert.equal(r.errors,1);assert.equal(r.settled,0);assert.match(l.notes[0][2],/^provider error:/);}});
