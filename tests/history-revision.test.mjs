import test from 'node:test';
import assert from 'node:assert/strict';
import {forecastHistoryRevision,recordHistoryRevision} from '../src/history-revision.mjs';

test('history revisions invalidate only upcoming competitions using that history',async()=>{
 const values=new Map(),env={LIVE_CACHE:{get:async key=>values.has(key)?JSON.parse(values.get(key)):null,put:async(key,value)=>values.set(key,value)}};
 await recordHistoryRevision(env,'Premier League','2026','2026-12-01T00:00:00.000Z');
 await recordHistoryRevision(env,'Premier League','2025','2026-11-30T00:00:00.000Z');
 await recordHistoryRevision(env,'CAF Champions League','expanded','2026-12-01T01:00:00.000Z');
 const matches=[{league:'Premier League',status:'upcoming'},{league:'CAF Champions League',status:'upcoming'},{league:'FA Cup',status:'finished'},{league:'Premier League',status:'upcoming',stale:true}];
 const first=await forecastHistoryRevision(env,matches,Date.parse('2026-12-01T02:00:00Z'));
 assert.deepEqual(JSON.parse(first).map(([league,revision])=>[league,revision.length]),[['CAF Champions League',1],['Premier League',2]]);
 await recordHistoryRevision(env,'Premier League','2025','2026-12-01T02:30:00.000Z');
 assert.notEqual(await forecastHistoryRevision(env,matches,Date.parse('2026-12-01T02:00:00Z')),first);
});
