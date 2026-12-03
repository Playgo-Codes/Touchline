import test from 'node:test';
import assert from 'node:assert/strict';
import {competitionStrength} from '../src/competition-strength.mjs';
test('unverified memberships cannot establish strength',()=>assert.equal(competitionStrength([{id:'1',season:'2026',homeLeague:'A',awayLeague:'B',homeGoals:2,awayGoals:0}]).groups.length,0));
test('verified distinct matches count once and insufficient samples remain unranked',()=>{
 const m={id:'1',season:'2026',homeLeague:'A',awayLeague:'B',homeGoals:2,awayGoals:0,verifiedMembership:true,verifiedResult:true};
 const r=competitionStrength([m,m]);assert.equal(r.groups[0].rows[0].played,1);assert.equal(r.groups[0].rows[0].strengthRank,null);
});
