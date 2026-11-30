import test from 'node:test';
import assert from 'node:assert/strict';
import {historicalScoreboardURL} from '../src/competition-history.mjs';
import {cafProbabilities} from '../src/caf-model.mjs';
import {backtestCAF} from '../src/caf-backtest.mjs';
const league='CAF Champions League',now=Date.parse('2026-11-30T12:00:00Z');
test('single date scoreboard uses single date parameter',()=>assert.equal(new URL(historicalScoreboardURL(league,'20261129','20261129')).searchParams.get('dates'),'20261129'));
test('CAF shadow rejects insufficient history and past fixtures',()=>{const m={league,home:'A',away:'B',status:'upcoming',kickoff:'2026-12-01T12:00:00Z'};assert.equal(cafProbabilities(m,{league,matches:[],retrievedAt:new Date(now).toISOString()},now),null);assert.equal(cafProbabilities({...m,kickoff:'2026-11-29T12:00:00Z'},null,now),null)});
test('empty CAF evaluation cannot qualify for review',()=>{const r=backtestCAF(league,{matches:[]});assert.equal(r.evaluated,0);assert.equal(r.accuracy,null);assert.equal(r.reviewEligible,false);assert.equal(r.modelEnabled,false)});
