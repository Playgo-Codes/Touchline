import test from 'node:test';
import assert from 'node:assert/strict';
import {rankScorers} from '../src/team-profile.mjs';
const player=(id,goals)=>({id,name:'Player '+id,club:'Club',goals});
test('rank scorers descending and retain zero goals',()=>assert.deepEqual(rankScorers([player('1',0),player('2',8),player('3',4)]).map(x=>x.goals),[8,4,0]));
test('reject invalid and missing statistics',()=>assert.deepEqual(rankScorers([player('1',null),player('2',-1),player('3',1.5),player('',4),null]),[]));
test('deduplicate identical counts and exclude conflicts permanently',()=>assert.deepEqual(rankScorers([player('1',4),player('1',5),player('1',4),player('2',3),player('2',3)]).map(x=>x.id),['2']));
test('missing dataset returns empty ranking',()=>assert.deepEqual(rankScorers(null),[]));
