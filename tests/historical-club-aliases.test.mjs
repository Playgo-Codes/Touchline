import test from 'node:test';
import assert from 'node:assert/strict';
import {teamKey} from '../src/multi-league.mjs';
for(const [historical,fixture] of [['Goztep','Goztepe'],['Espanol','Espanyol'],['Sp Braga','Braga'],['Sp Lisbon','Sporting CP']]){
 test(`Historical identity: ${historical} -> ${fixture}`,()=>assert.equal(teamKey(historical),teamKey(fixture)));
}
