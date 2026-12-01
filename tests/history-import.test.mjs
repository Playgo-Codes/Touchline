import test from 'node:test';
import assert from 'node:assert/strict';
import {stageHistoricalResults} from '../src/history-import.mjs';
const opts={league:'FA Cup',source:'https://example.org/results',now:Date.UTC(2026,11,1)};
const row={league:'FA Cup',date:'2026-11-20',home:'A',away:'B',homeGoals:2,awayGoals:1,status:'finished',regulationFinal:true,recordId:'1'};
test('staging preserves provenance and rejects duplicates and conflicts',()=>{
 const r=stageHistoricalResults([row,row,{...row,homeGoals:3}],opts);
 assert.equal(r.accepted.length,1);assert.equal(r.duplicates,1);assert.equal(r.rejected[0].reason,'conflicting-result');assert.equal(r.accepted[0].provenance.recordId,'1');assert.equal(r.modelEnabled,false);
});
test('staging rejects future, impossible dates, non-final and invalid scores',()=>{
 const r=stageHistoricalResults([{...row,date:'2026-12-01'},{...row,date:'2026-11-31'},{...row,regulationFinal:false},{...row,homeGoals:-1}],opts);
 assert.equal(r.accepted.length,0);assert.equal(r.rejected.length,4);
});
test('existing records are not overwritten',()=>{
 const first=stageHistoricalResults([row],opts);
 const r=stageHistoricalResults([{...row,awayGoals:3}],{...opts,existing:first.accepted});
 assert.equal(r.accepted.length,0);assert.equal(r.rejected.length,1);
});
