import test from 'node:test';
import assert from 'node:assert/strict';
import {updateRecoveryMemory} from '../src/agents.mjs';
test('persistent incident survives skipped runs and closes only on completion',()=>{let e={state:'failed',failureReason:'HTTP 429',finishedAt:'2026-12-05T10:00:00Z'};let m=updateRecoveryMemory(null,e);assert.equal(m.incident.category,'rate-limit');m=updateRecoveryMemory(m,e);assert.equal(m.incident.attempts,2);m=updateRecoveryMemory(m,{state:'skipped'});assert.equal(m.incident.attempts,2);m=updateRecoveryMemory(m,{state:'completed',finishedAt:e.finishedAt});assert.equal(m.incident,null);assert.equal(m.recoveredIncidents,1);assert.equal(m.failureCounts['rate-limit'],2);});
