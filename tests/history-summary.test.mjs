import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeHistory} from '../src/history-summary.mjs';

test('counts complete, in-progress and not-started leagues and sums verified matches',()=>{
  const s=summarizeHistory([
    {league:'A',matches:300,backfillComplete:true,backfillProgress:1,backfillDatesRemaining:0},
    {league:'B',matches:40,backfillComplete:false,backfillProgress:0.4,backfillDatesRemaining:90},
    {league:'C',matches:0,backfillComplete:false,backfillProgress:0,backfillDatesRemaining:365},
  ]);
  assert.equal(s.leagues,3);
  assert.equal(s.verifiedMatches,340);
  assert.equal(s.complete,1);
  assert.equal(s.inProgress,1);
  assert.equal(s.notStarted,1);
});
test('gaps list the largest remaining backfill first and cap at ten',()=>{
  const rows=Array.from({length:12},(_,i)=>({league:'L'+i,matches:0,backfillComplete:false,backfillProgress:0,backfillDatesRemaining:i}));
  const s=summarizeHistory(rows);
  assert.equal(s.gaps.length,10);
  assert.equal(s.gaps[0].league,'L11');
  assert.equal(s.gaps[0].remainingDates,11);
});
test('empty input is an empty report, not an error',()=>{
  const s=summarizeHistory([]);
  assert.deepEqual(s,{leagues:0,verifiedMatches:0,complete:0,inProgress:0,notStarted:0,gaps:[]});
});
