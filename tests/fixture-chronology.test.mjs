import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../src/dashboard.js',import.meta.url),'utf8');
const order=source.slice(source.indexOf('function kickoffOrder('),source.indexOf('function visible()'));
const compare=vm.runInNewContext(order+';kickoffOrder');
test('sort kickoff across leagues and timezone offsets',()=>{
 const matches=[{home:'Late',league:'A',kickoff:'2026-12-05T20:00:00+03:00'},{home:'Early',league:'Z',kickoff:'2026-12-05T11:45:00+03:00'},{home:'Middle',league:'B',kickoff:'2026-12-05T10:00:00Z'}];
 assert.deepEqual(matches.sort(compare).map(m=>m.home),['Early','Middle','Late']);
});
test('sort dates before clock times and preserve finished reverse ordering',()=>{
 const a={kickoff:'2026-12-05T23:00:00+03:00'},b={kickoff:'2026-12-06T01:00:00+03:00'};
 assert.ok(compare(a,b)<0);
 assert.ok(compare(b,a)>0);
 assert.ok(source.includes("status==='finished'?kickoffOrder(b,a):kickoffOrder(a,b)"));
});
test('overview retains all 85 matching fixtures in chronological order',()=>{
 const line=source.split('\n').find(l=>l.includes('const all=candidates;'));
 assert.ok(line);
 const candidates=Array.from({length:85},(_,i)=>({id:i}));
 const result=vm.runInNewContext(line+';all',{candidates});
 assert.equal(result.length,85);
 assert.deepEqual(Array.from(result,m=>m.id),Array.from({length:85},(_,i)=>i));
});
