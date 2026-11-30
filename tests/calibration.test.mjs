import test from 'node:test';
import assert from 'node:assert/strict';
import {calibrationReview} from '../src/calibration.mjs';
test('calibration requires sufficient settled evidence',()=>assert.equal(calibrationReview([]).state,'collecting'));
test('calibration separates training from holdout and never promotes automatically',()=>{const rows=Array.from({length:120},(_,i)=>({forecast:{kickoff:new Date(Date.UTC(2025,0,1+i)).toISOString(),probs:[.7,.2,.1]},result:{actual:i%3,settledAt:new Date(Date.UTC(2025,0,1+i,3)).toISOString()}}));const r=calibrationReview(rows);assert.equal(r.state,'review');assert.equal(r.training,84);assert.equal(r.holdout,36);assert.equal(r.automaticPromotion,false);assert.ok(Number.isFinite(r.candidateLogLoss))});
