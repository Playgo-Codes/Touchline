import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceScore} from '../src/evidence-score.mjs';
test('complete evidence reaches 100 without changing eligibility',()=>{const now=Date.now();const r=evidenceScore({verification:{passed:true},games:[10,12],historyDate:new Date(now).toISOString(),consensus:{state:'agreement'},h2hCount:5},now);assert.equal(r.score,100);assert.equal(r.eligible,true)});
test('missing evidence does not fabricate confidence',()=>{const r=evidenceScore({});assert.equal(r.score,0);assert.equal(r.eligible,false)});
