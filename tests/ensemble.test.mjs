import test from 'node:test';
import assert from 'node:assert/strict';
import {ensemble} from '../src/ensemble.mjs';
test('ensemble normalizes and preserves champion',()=>{const f={home:'A',away:'B',probs:[.6,.2,.2]};const s={model:'venue-form-challenger-v1',mode:'shadow',probs:[.4,.3,.3]};const r=ensemble(f,s,null);assert.ok(Math.abs(r.probs.reduce((a,b)=>a+b,0)-1)<1e-9);assert.equal(r.recommendation.team,'A');assert.deepEqual(f.probs,[.6,.2,.2])});
test('missing shadow yields no ensemble',()=>assert.equal(ensemble({probs:[.6,.2,.2]},null,null),null));
