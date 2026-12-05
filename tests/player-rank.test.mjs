import test from 'node:test';
import assert from 'node:assert/strict';
import {rankPlayers} from '../src/player-rank.mjs';
const p={id:'1',name:'Player',league:'Test',season:'2026',position:'FW',minutes:900,stats:{goals:10,assists:5,shotsOnTarget:20},provenance:{provider:'test',recordId:'1'}};
test('normalizes performance per 90 minutes',()=>assert.equal(rankPlayers([p]).groups[0][0].score,6));
test('rejects missing metrics and insufficient minutes',()=>assert.equal(rankPlayers([{...p,minutes:100},{...p,stats:{goals:10}}]).groups.length,0));
test('excludes conflicting records',()=>assert.equal(rankPlayers([p,{...p,minutes:1800}]).groups.length,0));
test('does not mix competitions or seasons',()=>assert.equal(rankPlayers([p,{...p,season:'2025'}]).groups.length,2));

import {rankGlobalPlayers} from '../src/player-rank.mjs';
test('global eligibility combines minutes across competitions and deduplicates',()=>{const a={...p,minutes:450,provenance:{provider:'ESPN',recordId:'1'}};const b={...a,league:'Cup'};const r=rankGlobalPlayers([a,a,b]);assert.equal(r.groups[0][0].minutes,900);assert.equal(r.groups[0][0].competitions.length,2);assert.equal(r.groups[0][0].stats.goals,20);});
test('global ranking rejects conflicting competition totals',()=>{const a={...p,provenance:{provider:'ESPN',recordId:'1'}};assert.equal(rankGlobalPlayers([a,{...a,minutes:1800}]).groups.length,0);});
