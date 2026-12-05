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
test('overview selects earliest fixtures rather than confidence ranked picks',()=>{
 const line=source.split('\n').find(l=>l.includes("const all=page==='overview'"));
 assert.ok(line);
 const now=Date.now(),candidates=Array.from({length:20},(_,i)=>({status:'upcoming',kickoff:new Date(now+(i+1)*3600000).toISOString(),id:i}));
 const result=vm.runInNewContext(line+';all',{page:'overview',status:'upcoming',candidates,matchStatus:m=>m.status});
 assert.deepEqual(Array.from(result,m=>m.id),Array.from({length:15},(_,i)=>i));
});
