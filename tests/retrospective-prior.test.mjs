import test from 'node:test';
import assert from 'node:assert/strict';
import {attachRetroactiveForecast} from '../src/retroactive-backfill.mjs';
import {crossLeagueEstimate} from '../src/cross-league-model.mjs';
test('retrospective fallback ignores target score and future evidence',()=>{
 const pool=Array.from({length:25},(_,i)=>({date:'2025-01-'+String(i+1).padStart(2,'0'),home:'Known A',away:'Known B',homeGoals:2,awayGoals:1}));
 const m={league:'FA Cup',home:'Unknown A',away:'Unknown B',kickoff:'2025-02-01T12:00:00Z'};
 const a=attachRetroactiveForecast({...m,score:[9,0]},pool,0);
 const b=attachRetroactiveForecast({...m,score:[0,9]},[...pool,{date:'2025-02-02',home:m.home,away:m.away,homeGoals:0,awayGoals:9}],0);
 assert.ok(a);assert.deepEqual(a,b);assert.equal(a.eligibleForRanking,false);
 assert.ok(Math.abs(a.probs.reduce((s,p)=>s+p,0)-1)<1e-6);
 assert.equal(crossLeagueEstimate(pool,m.home,m.away,m.kickoff),null);
});
