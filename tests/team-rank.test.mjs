import test from 'node:test';
import assert from 'node:assert/strict';
import {rankTeams} from '../src/team-rank.mjs';
const row={league:'Test',providerId:'1',homeProviderTeamId:'a',awayProviderTeamId:'b',home:'A',away:'B',homeGoals:2,awayGoals:0,provenance:{provider:'test'}};
test('duplicate matches count once',()=>{const r=rankTeams([row,row],{minMatches:1});assert.equal(r.groups.Test[0].played,1);assert.equal(r.groups.Test[0].rank,1);assert.equal(r.groups.Test[0].winRate,1);});
test('insufficient samples remain unranked',()=>assert.equal(rankTeams([row]).groups.Test[0].rank,null));
test('conflicting scores are excluded',()=>assert.equal(rankTeams([row,{...row,homeGoals:3}]).conflicts,1));
