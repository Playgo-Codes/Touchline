import test from 'node:test';import assert from 'node:assert/strict';import {mergeLive} from '../src/live.mjs';import {readSnapshot} from '../src/schedule-cache.mjs';
const now=Date.UTC(2026,10,30),kickoff=new Date(now+86400000).toISOString();
const m={league:'La Liga',home:'A',away:'B',providerId:'123',kickoff,status:'upcoming',model:'venue-poisson-v1',verification:{passed:true},historyDate:new Date(now-1000).toISOString()};
test('rescheduled fixture invalidates forecast',()=>{const r=mergeLive([m],{games:[{...m,kickoff:new Date(now+90000000).toISOString()}]});assert.equal(r[0].verification.passed,false);assert.equal(r[0].analysisPending,true)});
test('different provider identity cannot inherit forecast',()=>{const r=mergeLive([m],{games:[{...m,providerId:'456'}]});assert.equal(r[0].verification.passed,false)});
test('invalid historical timestamp fails closed',()=>{for(const historyDate of [null,'bad',new Date(now+1000).toISOString()])assert.equal(readSnapshot({analysedAt:new Date(now).toISOString(),matches:[{...m,historyDate}]},now).matches[0].verification.passed,false)});
