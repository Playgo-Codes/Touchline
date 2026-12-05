import test from 'node:test';
import assert from 'node:assert/strict';
import {rankAppearances} from '../src/appearance-rank.mjs';
test('combines distinct competitions without double counting',()=>{
 const r={id:'1',name:'Player',season:'2026',position:'FW',league:'A',stats:{appearances:5,totalGoals:4,goalAssists:2,shotsOnTarget:8}};
 const result=rankAppearances([r,r,{...r,league:'B'}]);
 assert.equal(result.groups[0][0].appearances,10);
 assert.equal(result.groups[0][0].stats.totalGoals,8);
});
test('does not rank missing metrics or unsupported positions',()=>{
 assert.equal(rankAppearances([{id:'1',name:'Player',season:'2026',league:'A',position:'DF',stats:{appearances:20}}]).groups.length,0);
});
