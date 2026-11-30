import test from 'node:test';
import assert from 'node:assert/strict';
import {corroborateResult} from '../src/secondary-verification.mjs';
const f={league:'La Liga',home:'A',away:'B',kickoff:'2026-12-01T20:00:00Z'},r={score:[2,1]},m={league:f.league,home:'A',away:'B',date:'2026-12-01',homeGoals:2,awayGoals:1},h={league:f.league,source:'https://www.football-data.co.uk/mmz4281/2627/SP1.csv',matches:[m]};
test('matching secondary score is corroborated',()=>assert.equal(corroborateResult(f,r,h).state,'corroborated'));
test('conflicting score is not corroborated',()=>assert.equal(corroborateResult(f,{score:[0,1]},h).state,'conflict'));
test('missing and ambiguous records remain unavailable',()=>{assert.equal(corroborateResult(f,r,null).state,'unavailable');assert.equal(corroborateResult(f,r,{...h,matches:[m,m]}).state,'unavailable')});
