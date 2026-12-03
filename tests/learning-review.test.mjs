import test from 'node:test';
import assert from 'node:assert/strict';
import {learningReview} from '../src/learning-review.mjs';
test('empty review collects evidence',()=>{const r=learningReview([]);assert.deepEqual(r.leagues,{});assert.equal(r.automaticPromotion,false)});
test('disputed outcomes excluded and misses classified',()=>{const forecast={league:'La Liga',recommendation:{team:'A',winProbability:.8},probs:[.8,.1,.1]};const result={actual:1,correct:false};const r=learningReview([{forecast,result},{forecast,result:{...result,secondary:{state:'conflict'}}}]);assert.equal(r.leagues['La Liga'].sample,1);assert.equal(r.failures.draw,1);assert.equal(r.failures.highConfidence,1);assert.equal(r.leagues['La Liga'].candidates[0].state,'collecting')});
