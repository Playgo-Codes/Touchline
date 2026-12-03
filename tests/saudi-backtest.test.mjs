import test from 'node:test';
import assert from 'node:assert/strict';
import {backtestSaudi} from '../src/caf-backtest.mjs';
const row={league:'Saudi Pro League',date:'2025-09-01',season:2025,providerId:'123',home:'A',away:'B',homeProviderTeamId:'1',awayProviderTeamId:'2',homeGoals:2,awayGoals:0};
test('Saudi backtest deduplicates identical events and rejects conflicting identities',()=>{
 const r=backtestSaudi({matches:[row,{...row},{...row,providerId:'124',awayProviderTeamId:'1'},{...row,providerId:'125',homeProviderTeamId:undefined}]});
 assert.equal(r.available,1);assert.equal(r.evaluated,0);assert.equal(r.seasons,0);assert.equal(r.teams,0);assert.equal(r.reviewEligible,false);assert.equal(r.productionRecommendationsEnabled,false);
 assert.equal(backtestSaudi({matches:[row,{...row,homeGoals:3}]}).available,0);
});
