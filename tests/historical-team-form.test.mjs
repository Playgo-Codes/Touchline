import test from 'node:test';
import assert from 'node:assert/strict';
import {historicalTeamForm} from '../src/team-profile.mjs';
test('historical form counts results from the selected team perspective',()=>{
 const rows=[{homeProviderTeamId:'1',awayProviderTeamId:'2',homeGoals:2,awayGoals:0},{homeProviderTeamId:'2',awayProviderTeamId:'1',homeGoals:3,awayGoals:1},{homeProviderTeamId:'1',awayProviderTeamId:'3',homeGoals:1,awayGoals:1}];
 const form=historicalTeamForm(rows,'1');
 assert.deepEqual(form.last5,{played:3,won:1,draw:1,lost:1,goalsFor:4,goalsAgainst:4,points:4});
 assert.equal(form.home.played,2);assert.equal(form.away.lost,1);
 assert.equal(historicalTeamForm(rows,'9').last20.played,0);
});
