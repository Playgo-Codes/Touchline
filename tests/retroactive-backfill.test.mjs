import test from 'node:test';
import assert from 'node:assert/strict';
import {attachRetroactiveForecast} from '../src/retroactive-backfill.mjs';

const pool=Array.from({length:24},(_,i)=>({
  date:new Date(Date.UTC(2024,7,i+1)).toISOString().slice(0,10),
  home:i%3===0?'A':i%3===1?'B':'C',
  away:i%3===0?'B':i%3===1?'C':'A',
  homeGoals:i%3,awayGoals:(i+1)%3
}));

const fixture={league:'Premier League',home:'A',away:'C',kickoff:'2024-12-31T15:00:00Z'};

test('retroactive forecast is produced and labeled correctly',()=>{
  const f=attachRetroactiveForecast(fixture,pool);
  assert.ok(f);
  assert.equal(f.mode,'retroactive-backfill');
  assert.equal(f.eligibleForRanking,false);
  assert.equal(f.recommendation.qualifies,false);
  assert.equal(f.source,'retroactive-no-leakage');
  assert.equal(f.model,'cross-league-elo-v1');
  assert.ok(Math.abs(f.probs.reduce((s,x)=>s+x,0)-1)<1e-6,'normalized');
});

test('NO LEAKAGE: forecast is identical whether or not the result is present',()=>{
  const now=1704067200000; // fixed timestamp so forecastAt is stable
  const withoutResult=attachRetroactiveForecast({league:'Premier League',home:'A',away:'C',kickoff:'2024-12-31T15:00:00Z'},pool,now);
  const withResult=attachRetroactiveForecast({league:'Premier League',home:'A',away:'C',kickoff:'2024-12-31T15:00:00Z',score:[3,0],homeGoals:3,awayGoals:0,predictionReview:'not-recorded'},pool,now);
  assert.deepEqual(withoutResult,withResult,'forecast must not depend on the known result');
});

test('returns null when evidence pool is too small (no fabrication)',()=>{
  const f=attachRetroactiveForecast(fixture,pool.slice(0,5));
  assert.equal(f,null);
});

test('returns null for invalid kickoff',()=>{
  const f=attachRetroactiveForecast({league:'Premier League',home:'A',away:'C',kickoff:'not-a-date'},pool);
  assert.equal(f,null);
});
