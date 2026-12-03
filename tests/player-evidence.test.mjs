import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRosterEvidence} from '../src/player-evidence.mjs';
const group={season:{year:2026},league:{slug:'eng.1'},scope:'competition-season',stats:[{name:'minutesPlayed',value:900},{name:'goals',value:10},{name:'assists',value:0},{name:'shotsOnTarget',value:20}]};
const parse=g=>parseRosterEvidence({athletes:[{id:'1',displayName:'Test',position:{abbreviation:'F'},statistics:[g]}]},'Premier League','eng.1','360','https://example.com');
test('accepts explicitly scoped complete evidence',()=>assert.equal(parse(group).length,1));
test('rejects unspecified scope and missing metrics',()=>{assert.equal(parse({...group,scope:undefined}).length,0);assert.equal(parse({...group,stats:group.stats.slice(0,2)}).length,0);});
