import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverResults} from '../src/result-recovery.mjs';
const now=Date.UTC(2026,11,5);
const p={id:'test',league:'La Liga',providerId:'123',home:'A',away:'B',kickoff:'2026-12-04T19:00:00.000Z'};
function fake(){const notes=[];return {notes,recoveryCandidates:()=>[p],reconcile:()=>0,noteRecovery:(...args)=>notes.push(args)}}
test('recovery records provider failure without settlement',async()=>{const l=fake();const r=await recoverResults(l,now,async()=>new Response('',{status:503}));assert.equal(r.errors,1);assert.equal(r.settled,0);assert.equal(l.notes.length,1);assert.equal(l.notes[0][0],'test');assert.equal(l.notes[0][1],now);assert.match(l.notes[0][2],/^provider error: HTTP 503$/)});
test('recovery queries a 3-day window and records missing match',async()=>{const l=fake();const r=await recoverResults(l,now,async url=>{assert.match(url,/dates=20261203-20261205/);return Response.json({events:[]})});assert.equal(r.checked,1);assert.equal(r.settled,0);assert.deepEqual(l.notes,[['test',now,'not found']])});
