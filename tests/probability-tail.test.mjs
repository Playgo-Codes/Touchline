import test from 'node:test';
import assert from 'node:assert/strict';
import {probabilityForecast} from '../src/probability.mjs';
test('optimized probabilities agree with full 120-term reference',()=>{for(const [h,a] of [[0,0],[.1,1.2],[1.5,2.3],[30,30],[30,0]]){const poisson=r=>{const p=[Math.exp(-r)];for(let i=1;i<120;i++)p.push(p[i-1]*r/i);const s=p.reduce((a,b)=>a+b,0);return p.map(x=>x/s)};const p=[0,0,0];poisson(h).forEach((x,i)=>poisson(a).forEach((y,j)=>p[i>j?0:i===j?1:2]+=x*y));const actual=probabilityForecast('A','B',{homeGoals:h,awayGoals:a});assert.ok(actual.probs.every((v,i)=>Math.abs(v-p[i])<1e-12));assert.equal(actual.display.reduce((a,b)=>a+b,0),100)}});
