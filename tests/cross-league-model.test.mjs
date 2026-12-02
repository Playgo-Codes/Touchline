import test from 'node:test';
import assert from 'node:assert/strict';
import {eloRatings,crossLeagueEstimate,crossLeagueForecast} from '../src/cross-league-model.mjs';

const sample=[
 {date:'2024-08-01',home:'A',away:'B',homeGoals:2,awayGoals:0},
 {date:'2024-08-08',home:'B',away:'C',homeGoals:1,awayGoals:1},
 {date:'2024-08-15',home:'C',away:'A',homeGoals:0,awayGoals:3},
 {date:'2024-08-22',home:'A',away:'C',homeGoals:1,awayGoals:0},
 {date:'2024-08-29',home:'B',away:'A',homeGoals:0,awayGoals:2},
 {date:'2024-09-05',home:'C',away:'B',homeGoals:2,awayGoals:2},
 {date:'2024-09-12',home:'A',away:'B',homeGoals:3,awayGoals:1},
 {date:'2024-09-19',home:'B',away:'C',homeGoals:0,awayGoals:1},
 {date:'2024-09-26',home:'C',away:'A',homeGoals:1,awayGoals:4},
 {date:'2024-10-03',home:'A',away:'C',homeGoals:2,awayGoals:2},
 {date:'2024-10-10',home:'C',away:'B',homeGoals:1,awayGoals:0},
 {date:'2024-10-17',home:'B',away:'A',homeGoals:1,awayGoals:3},
 {date:'2024-10-24',home:'A',away:'B',homeGoals:1,awayGoals:0},
 {date:'2024-10-31',home:'C',away:'A',homeGoals:0,awayGoals:2},
 {date:'2024-11-07',home:'B',away:'C',homeGoals:2,awayGoals:1},
 {date:'2024-11-14',home:'A',away:'C',homeGoals:2,awayGoals:1},
 {date:'2024-11-21',home:'C',away:'B',homeGoals:0,awayGoals:0},
 {date:'2024-11-28',home:'A',away:'B',homeGoals:4,awayGoals:0},
 {date:'2024-12-05',home:'B',away:'A',homeGoals:1,awayGoals:2},
 {date:'2024-12-12',home:'C',away:'A',homeGoals:1,awayGoals:5},
];

test('eloRatings is deterministic and updates with results',()=>{
  const r1=eloRatings(sample);const r2=eloRatings(sample);
  assert.deepEqual([...r1.keys()].sort(),[...r2.keys()].sort());
  const a=r1.get('a');assert.ok(a,'team A rated');
  assert.ok(a.rating>1500,'team A (dominant) should be above base');
  const c=r1.get('c');assert.ok(c.rating<1500,'team C (weak) should be below base');
});

test('crossLeagueEstimate returns null when the pool is too small (no fabrication)',()=>{
  const est=crossLeagueEstimate(sample.slice(0,5),'A','B','2024-12-12');
  assert.equal(est,null);
});

test('crossLeagueEstimate produces finite, clamped expected goals',()=>{
  const est=crossLeagueEstimate(sample,'A','C','2024-12-31');
  assert.ok(est,'large pool should yield an estimate');
  assert.ok(Number.isFinite(est.homeGoals)&&est.homeGoals>=0.2&&est.homeGoals<=4,'homeGoals clamped');
  assert.ok(Number.isFinite(est.awayGoals)&&est.awayGoals>=0.2&&est.awayGoals<=4,'awayGoals clamped');
  assert.equal(est.model,'cross-league-elo-v1');
});

test('crossLeagueForecast probabilities are normalized to 1 and stronger team favoured',()=>{
  const f=crossLeagueForecast(sample,'A','C','2024-12-31');
  assert.ok(f,'forecast produced');
  const sum=f.probs.reduce((s,x)=>s+x,0);
  assert.ok(Math.abs(sum-1)<1e-6,'1X2 probabilities sum to 1');
  assert.ok(f.probs[0]>f.probs[2],'dominant home A must be favoured over weak away C');
  assert.equal(f.recommendation.qualifies,false,'shadow never qualifies');
  assert.equal(f.eligibleForRanking,false);
  assert.equal(f.mode,'shadow');
});

test('crossLeagueForecast shrinks unknown teams to the prior (home advantage only, no fabrication)',()=>{
  const f=crossLeagueForecast(sample,'Unknown X','Unknown Y','2024-12-31');
  assert.ok(f,'init-rating fallback produces a prior estimate');
  assert.equal(f.games[0],0,'no prior games for unknown home');
  assert.equal(f.games[1],0,'no prior games for unknown away');
  assert.equal(f.recommendation.qualifies,false,'shadow never qualifies');
  // Equal ratings + home advantage => home slightly favoured, away below home.
  assert.ok(f.probs[0]>f.probs[2],'home advantage must favour the home side');
  assert.ok(f.probs[0]<0.5,'two unknown teams must not produce a qualified favourite');
});

test('colliding home/away identities are rejected',()=>{
  const est=crossLeagueEstimate(sample,'A','A','2024-12-12');
  assert.equal(est,null);
});
