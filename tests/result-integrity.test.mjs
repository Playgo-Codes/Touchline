import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLive} from '../src/live.mjs';
import {settle} from '../src/ledger.mjs';
const kickoff='2026-12-01T20:00:00.000Z',now=Date.parse(kickoff)+10800000;
const p={league:'La Liga',providerId:'123',home:'A',away:'B',kickoff,probs:[.6,.2,.2],recommendation:{team:'A'}};
function match(name,detail='Final'){return parseLive({events:[{id:'123',date:kickoff,competitions:[{status:{type:{name,detail,state:'post',completed:true}},competitors:[{homeAway:'home',team:{displayName:'A'},score:'2'},{homeAway:'away',team:{displayName:'B'},score:'1'}]}]}]},p.league)[0]}
test('ambiguous post status cannot settle',()=>assert.equal(settle(p,match('STATUS_ABANDONED'),now),null));
test('extra time final cannot settle regulation forecast',()=>assert.equal(settle(p,match('STATUS_FINAL','After extra time'),now),null));
test('regulation final records single source provenance',()=>{const r=settle(p,match('STATUS_FINAL'),now);assert.equal(r.source,'ESPN');assert.equal(r.verification,'single-source');assert.equal(r.correct,true)});
