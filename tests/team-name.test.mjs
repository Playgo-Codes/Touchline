import test from 'node:test';import assert from 'node:assert/strict';import {cleanTeamName} from '../src/team-name.mjs';import {teamKey} from '../src/multi-league.mjs';
test('repairs UTF-8 mojibake',()=>assert.equal(cleanTeamName('MÃ¡laga'),'Málaga'));
test('repairs Windows-1252 mojibake for cedilla',()=>assert.equal(cleanTeamName('Ã‡orum'),'Çorum'));
test('preserves valid Unicode and ASCII names',()=>{for(const n of ['Málaga','São Paulo','Ã','Chelsea','東京'])assert.equal(cleanTeamName(n),n)});
test('historical identity matches repaired spelling',()=>assert.equal(teamKey('MÃ¡laga'),teamKey('Málaga')));
