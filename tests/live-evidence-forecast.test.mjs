import test from 'node:test';
import assert from 'node:assert/strict';
import {liveEvidenceForecast} from '../src/live-evidence-forecast.mjs';
const m={status:'live',score:[1,0],minute:81,home:'Home',away:'Away'};
test('live lead yields normalized experimental forecast',()=>{const f=liveEvidenceForecast(m);assert.ok(f.probs[0]>f.probs[2]);assert.ok(Math.abs(f.probs.reduce((a,b)=>a+b,0)-1)<1e-12);assert.equal(f.verified,false);assert.equal(f.experimental,true);});
test('reject stale, invalid and non-regulation inputs',()=>{for(const x of [{stale:true},{minute:null},{minute:95},{score:[null,0]},{status:'finished'}])assert.equal(liveEvidenceForecast({...m,...x}),null);});
