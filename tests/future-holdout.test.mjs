import test from 'node:test';
import assert from 'node:assert/strict';
import {futureHoldout} from '../src/future-holdout.mjs';
test('empty holdout remains collecting',()=>{const r=futureHoldout([]);assert.equal(r.state,'collecting');assert.equal(r.futureHoldoutValidated,false)});
test('same kickoff never crosses chronological boundary',()=>{const rows=Array.from({length:10},(_,i)=>({forecast:{kickoff:'2026-12-01T12:00:00Z',recordedAt:'2026-11-30T12:00:00Z',probs:[.5,.3,.2],challenger:{model:'venue-form-challenger-v1',mode:'shadow',probs:[.5,.3,.2]}},result:{actual:0}}));const r=futureHoldout(rows);assert.equal(r.development.paired,0);assert.equal(r.holdout.paired,10);assert.equal(r.futureHoldoutValidated,false)});
