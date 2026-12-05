import test from 'node:test';
import assert from 'node:assert/strict';
import {saveRankHistory} from '../src/rank-history.mjs';
test('movement uses previous day and comparable method',async()=>{
 const map=new Map(),storage={get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)};
 await saveRankHistory(storage,'team:test','v1',[{id:'a',rank:8}],Date.parse('2026-12-01'));
 const r=await saveRankHistory(storage,'team:test','v1',[{id:'a',rank:5},{id:'b',rank:1}],Date.parse('2026-12-02'));
 assert.equal(r.movement[0].change,3);assert.equal(r.movement[1].isNew,true);
 const changed=await saveRankHistory(storage,'team:test','v2',[{id:'a',rank:1}],Date.parse('2026-12-03'));
 assert.equal(changed.movement[0].change,null);
});
