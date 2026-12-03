import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateGoals,teamKey} from '../src/multi-league.mjs';
const rows=Array.from({length:40},(_,i)=>({league:'La Liga',date:'2026-08-'+String(i%28+1).padStart(2,'0'),home:'A',away:'B',homeGoals:2,awayGoals:1}));
test('venue scoring estimates are positive',()=>{const r=estimateGoals(rows,'A','B','2026-09-01');assert.ok(r.homeGoals>r.awayGoals);assert.equal(r.leagueMatches,40)});
test('missing evidence and future results rejected',()=>{assert.equal(estimateGoals(rows,'C','B','2026-09-01'),null);assert.equal(estimateGoals(rows,'A','B','2026-08-01'),null);assert.equal(estimateGoals(rows.slice(0,3),'A','B','2026-09-01'),null)});
test('team aliases normalized',()=>assert.equal(teamKey('Man Utd'),teamKey('Manchester United')));
