import test from 'node:test';
import assert from 'node:assert/strict';
import {h2hModel} from '../src/h2h-model.mjs';
const base={homeGoals:1.5,awayGoals:1,games:[8,8]};
const rows=[1,2,3].map(i=>({league:'La Liga',date:'2025-01-0'+i,home:'Alpha',away:'Beta',homeGoals:3,awayGoals:0}));
test('H2H excludes same day and requires three meetings',()=>assert.equal(h2hModel(rows,'Alpha','Beta','2025-01-03',base),null));
test('H2H shadow normalizes probabilities',()=>{const p=h2hModel(rows,'Alpha','Beta','2025-01-04',base);assert.equal(p.model,'h2h-shadow-v1');assert.equal(p.sample,3);assert.ok(Math.abs(p.probs.reduce((a,b)=>a+b,0)-1)<1e-6);assert.equal(base.homeGoals,1.5)});
