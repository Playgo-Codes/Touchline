import test from 'node:test';
import assert from 'node:assert/strict';
import {probabilityForecast as forecast} from '../src/probability.mjs';
const run=(h,a)=>forecast('Home','Away',{homeGoals:h,awayGoals:a});
test('probabilities total 100 percent',()=>{for(const [h,a] of [[0,0],[1.4,1.1],[3,0.5],[30,30]]){const r=run(h,a);assert.equal(r.display.reduce((s,x)=>s+x,0),100);assert.ok(Math.abs(r.probs.reduce((s,x)=>s+x,0)-1)<1e-10);assert.ok(r.over15>=r.over25&&r.over25>=r.over35)}});
test('strong favorite qualifies',()=>{const r=run(3,0.5);assert.equal(r.recommendation.team,'Home');assert.equal(r.recommendation.qualifies,true)});
test('below threshold strongest team remains visible',()=>{const r=run(1.4,1.3);assert.equal(r.recommendation.team,'Home');assert.equal(r.recommendation.qualifies,false)});
test('equal teams and draw dominance',()=>{const r=run(0,0);assert.equal(r.recommendation.team,null);assert.equal(r.recommendation.drawMostLikely,true);assert.equal(r.exactScore,'0-0')});
test('missing or invalid estimates',()=>{assert.equal(forecast('A','B',null),null);assert.throws(()=>run(-1,2));assert.throws(()=>run(NaN,2))});
