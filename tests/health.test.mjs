import test from 'node:test';
import assert from 'node:assert/strict';
import {healthSummary} from '../src/health.mjs';
const now=Date.parse('2026-12-01T03:00:00Z');
const base={checkedAt:new Date(now).toISOString(),lastSuccess:new Date(now-60000).toISOString(),online:true,state:'online',providers:[{league:'Premier League',online:true,lastSuccess:new Date(now-60000).toISOString(),matchCount:12}]};
test('healthy watchdog requires recent real provider success',()=>{
 const r=healthSummary(base,now);
 assert.equal(r.watchdog,'healthy');
 assert.equal(r.providerCount,1);
});
test('a freshly checked but failed provider cycle is not healthy',()=>{
 const r=healthSummary({...base,online:false,state:'offline'},now);
 assert.equal(r.watchdog,'missed');
 assert.equal(r.feedOnline,false);
});
test('previous success older than watchdog window is missed',()=>{
 // Watchdog heartbeat window is 6 minutes (360000ms); age must exceed that to be missed.
 const r=healthSummary({...base,lastSuccess:new Date(now-7*60000).toISOString()},now);
 assert.equal(r.watchdog,'missed');
});
test('success inside the 6-minute heartbeat window remains healthy',()=>{
 const r=healthSummary({...base,lastSuccess:new Date(now-4*60000).toISOString()},now);
 assert.equal(r.watchdog,'healthy');
});
test('a stale provider degrades a healthy global heartbeat',()=>{
 const r=healthSummary({...base,providers:[{...base.providers[0],online:false,lastSuccess:new Date(now-240000).toISOString()}]},now);
 assert.equal(r.watchdog,'degraded');
 assert.equal(r.providerHealth[0].state,'stale');
});
test('future and invalid success timestamps fail closed',()=>{
 for(const lastSuccess of ['invalid',new Date(now+60000).toISOString(),null]){
  assert.equal(healthSummary({...base,lastSuccess},now).watchdog,'missed');
 }
});
