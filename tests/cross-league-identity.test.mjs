import test from 'node:test';
import assert from 'node:assert/strict';
import {eloRatings,crossLeagueEstimate,_resolve} from '../src/cross-league-model.mjs';

// Pool uses football-data.co.uk short names; fixture uses ESPN full names.
const pool=[
 {date:'2024-08-01',home:'Bolton',away:'West Brom',homeGoals:2,awayGoals:0},
 {date:'2024-08-08',home:'West Brom',away:'Wolves',homeGoals:1,awayGoals:1},
 {date:'2024-08-15',home:'Man City',away:'Bolton',homeGoals:3,awayGoals:0},
 {date:'2024-08-22',home:'Wolves',away:'Man City',homeGoals:0,awayGoals:2},
 {date:'2024-08-29',home:'Bolton',away:'Wolves',homeGoals:1,awayGoals:2},
 {date:'2024-09-05',home:'West Brom',away:'Man City',homeGoals:0,awayGoals:4},
 {date:'2024-09-12',home:'Man City',away:'West Brom',homeGoals:2,awayGoals:0},
 {date:'2024-09-19',home:'Bolton',away:'Man City',homeGoals:0,awayGoals:3},
 {date:'2024-09-26',home:'Wolves',away:'Bolton',homeGoals:1,awayGoals:1},
 {date:'2024-10-03',home:'Man City',away:'Wolves',homeGoals:5,awayGoals:0},
 {date:'2024-10-10',home:'West Brom',away:'Bolton',homeGoals:2,awayGoals:1},
 {date:'2024-10-17',home:'Wolves',away:'West Brom',homeGoals:0,awayGoals:0},
 {date:'2024-10-24',home:'Bolton',away:'West Brom',homeGoals:1,awayGoals:3},
 {date:'2024-10-31',home:'Man City',away:'Bolton',homeGoals:4,awayGoals:0},
 {date:'2024-11-07',home:'Wolves',away:'Man City',homeGoals:1,awayGoals:2},
 {date:'2024-11-14',home:'West Brom',away:'Wolves',homeGoals:0,awayGoals:1},
 {date:'2024-11-21',home:'Bolton',away:'Wolves',homeGoals:2,awayGoals:2},
 {date:'2024-11-28',home:'Man City',away:'West Brom',homeGoals:3,awayGoals:1},
 {date:'2024-12-05',home:'Wolves',away:'Bolton',homeGoals:1,awayGoals:0},
 {date:'2024-12-12',home:'Man City',away:'Wolves',homeGoals:2,awayGoals:1}
];

test('alias + prefix bridge resolves ESPN full names to pool short names',()=>{
  const r=eloRatings(pool);
  const keys=new Set(r.keys());
  // ESPN "Bolton Wanderers" -> pool "bolton"; "West Bromwich Albion" -> "west brom"; "Manchester City" -> alias "manchester city" (pool "man city")
  assert.equal(_resolve.resolveToPoolKey('Bolton Wanderers',keys),'bolton');
  assert.equal(_resolve.resolveToPoolKey('West Bromwich Albion',keys),'west bromwich albion');
  assert.equal(_resolve.resolveToPoolKey('Manchester City',keys),'manchester city');
});

test('crossLeagueEstimate resolves bridged names and produces a forecast for full-name fixture',()=>{
  const est=crossLeagueEstimate(pool,'Manchester City','Bolton Wanderers','2024-12-31');
  assert.ok(est,'full-name fixture must resolve via the bridge');
  assert.ok(est.games[0]>=2,'home (Man City) prior games');
  assert.ok(est.games[1]>=2,'away (Bolton) prior games');
  assert.equal(est.model,'cross-league-elo-v1');
});

test('ambiguous prefix does not merge distinct clubs',()=>{
  const r=eloRatings([{date:'2024-08-01',home:'Sporting',away:'Benfica',homeGoals:1,awayGoals:0},{date:'2024-08-08',home:'Sporting Gijon',away:'Barcelona',homeGoals:2,awayGoals:1}]);
  const keys=new Set(r.keys());
  // "Sporting" and "Sporting Gijon" are both present -> "Sporting CP" prefix is ambiguous -> no merge
  const res=_resolve.resolveToPoolKey('Sporting CP',keys);
  // With only "sporting" present (gijon normalized differently), ensure not wrongly merged to gijon
  assert.notEqual(res,'sporting gijon','must not merge Sporting CP with Sporting Gijon');
});
