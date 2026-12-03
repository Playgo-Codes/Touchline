import test from 'node:test';
import assert from 'node:assert/strict';
import {teamForm,challenger} from '../src/challenger.mjs';
const rows=Array.from({length:8},(_,i)=>({date:'2026-11-'+String(i+1).padStart(2,'0'),home:'A',away:'B',homeGoals:3,awayGoals:0}));
const cutoff='2026-11-09T20:00:00Z',base={homeGoals:1.5,awayGoals:1,model:'venue-poisson-v1'};
test('form excludes same day and future and respects venue',()=>{const f=teamForm([...rows,{...rows[0],date:'2026-11-09',homeGoals:99}],'A',cutoff,'home');assert.equal(f.games,8);assert.ok(Math.abs(f.scored-3)<1e-9);assert.equal(teamForm(rows,'A',cutoff,'away').games,0)});
test('challenger is bounded and normalized',()=>{const c=challenger(rows,'A','B',cutoff,base);assert.equal(c.mode,'shadow');assert.ok(c.adjustments.every(x=>x>=.85-1e-12&&x<=1.15+1e-12));assert.ok(Math.abs(c.probs.reduce((a,b)=>a+b,0)-1)<1e-10);assert.equal(base.homeGoals,1.5)});
test('insufficient venue sample produces no challenger',()=>assert.equal(challenger(rows.slice(0,3),'A','B',cutoff,base),null));
