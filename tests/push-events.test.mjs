import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEvents} from '../src/push-events.mjs';
import {validSubscription} from '../src/push-subscriptions.mjs';
const now=Date.parse('2026-11-30T16:00:00Z');
const match={league:'Test',providerId:'1',home:'Home',away:'Away',kickoff:new Date(now+600000).toISOString(),status:'upcoming'};
test('reminder fires once, followed by kickoff, score, half time and final',()=>{
 let r=detectEvents([match],{},now);assert.deepEqual(r.events.map(e=>e.type),['soon']);
 r=detectEvents([match],r.next,now+1000);assert.equal(r.events.length,0);
 r=detectEvents([{...match,status:'live',score:[0,0]}],r.next,now+600000);assert.deepEqual(r.events.map(e=>e.type),['kickoff']);
 r=detectEvents([{...match,status:'live',score:[1,0],half:'HT'}],r.next,now+3300000);assert.deepEqual(r.events.map(e=>e.type),['score','half']);
 r=detectEvents([{...match,status:'finished',score:[1,0]}],r.next,now+7200000);assert.deepEqual(r.events.map(e=>e.type),['final']);
});
test('stale match and initial live score do not trigger transitions',()=>{
 assert.equal(detectEvents([{...match,stale:true}],{},now).events.length,0);
 assert.equal(detectEvents([{...match,status:'live',score:[2,1]}],{},now).events.length,0);
});
test('subscription rejects non-HTTPS and unrelated endpoints',()=>{
 const keys={p256dh:'A'.repeat(87),auth:'A'.repeat(22)};
 assert.equal(validSubscription({endpoint:'https://fcm.googleapis.com/fcm/send/test',keys}),true);
 for(const endpoint of ['http://fcm.googleapis.com/test','https://example.com/test','https://fcm.googleapis.com.example.com/test','https://user@fcm.googleapis.com/test'])assert.equal(validSubscription({endpoint,keys}),false);
});
