import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRosterEvidence} from '../src/player-evidence.mjs';
const group={season:{year:2026},league:{slug:'eng.1'},scope:'competition-season',stats:[{name:'minutesPlayed',value:900},{name:'goals',value:10},{name:'assists',value:0},{name:'shotsOnTarget',value:20}]};
const parse=g=>parseRosterEvidence({athletes:[{id:'1',displayName:'Test',position:{abbreviation:'F'},statistics:[g]}]},'Premier League','eng.1','360','https://example.com');
test('accepts explicitly scoped complete evidence',()=>assert.equal(parse(group).length,1));
test('rejects unspecified scope and missing metrics',()=>{assert.equal(parse({...group,scope:undefined}).length,0);assert.equal(parse({...group,stats:group.stats.slice(0,2)}).length,0);});

import {parseRosterObservations} from '../src/player-evidence.mjs';
const obsPayload=(statistics)=>({season:{year:2026},team:{id:'359'},athletes:[{id:'1',displayName:'Test Player',position:{abbreviation:'F'},statistics}]});
test('reads the current provider format (array of stat groups)',()=>{
  const rows=parseRosterObservations(obsPayload([{name:'general',stats:[{name:'appearances',value:5},{name:'totalGoals',value:3}]}]),'Premier League','eng.1','359','https://example.com');
  assert.equal(rows.length,1);
  assert.equal(rows[0].stats.appearances,5);
  assert.equal(rows[0].stats.totalGoals,3);
});
test('still reads the legacy splits format',()=>{
  const rows=parseRosterObservations(obsPayload({splits:{type:'total',categories:[{stats:[{name:'appearances',value:4}]}]}}),'Premier League','eng.1','359','https://example.com');
  assert.equal(rows.length,1);
  assert.equal(rows[0].stats.appearances,4);
});
test('rejects a player with no appearances',()=>{
  const rows=parseRosterObservations(obsPayload([{name:'general',stats:[{name:'totalGoals',value:1}]}]),'Premier League','eng.1','359','https://example.com');
  assert.equal(rows.length,0);
});
