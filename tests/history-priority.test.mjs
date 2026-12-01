import test from 'node:test';
import assert from 'node:assert/strict';
import {selectHistoryRefresh} from '../src/predictions.mjs';
const now=Date.UTC(2026,11,1),h=3600000;
const c=(league,age,retry)=>({league,old:age===null?null:{retrievedAt:new Date(now-age*h).toISOString()},priorStatus:retry?{retryAt:new Date(now+h).toISOString()}:null});
test('oldest due history first, respecting provider backoff',()=>{assert.equal(selectHistoryRefresh([c('fresh',1),c('expired',25),c('due',7),c('blocked',null,true)],now).league,'expired');});
test('missing history takes priority and fresh caches are skipped',()=>{assert.equal(selectHistoryRefresh([c('expired',25),c('missing',null)],now).league,'missing');assert.equal(selectHistoryRefresh([c('fresh',5),c('blocked',30,true)],now),null);});
