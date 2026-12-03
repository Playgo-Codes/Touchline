import test from 'node:test';
import assert from 'node:assert/strict';
import {compareModels,consensus} from '../src/model-comparison.mjs';
import {snapshot} from '../src/ledger.mjs';
const shadow={mode:'shadow',model:'venue-form-challenger-v1',probs:[.7,.2,.1],recommendation:{team:'A'}};
const m={league:'La Liga',providerId:'1',home:'A',away:'B',kickoff:'2026-12-01T20:00:00Z',status:'upcoming',verification:{passed:true},probs:[.5,.3,.2],recommendation:{team:'A'},challenger:shadow};
test('snapshot retains valid challenger',()=>{assert.deepEqual(snapshot(m,Date.UTC(2026,10,30)).challenger,shadow);assert.equal(snapshot({...m,challenger:{...shadow,probs:[1,1,1]}},Date.UTC(2026,10,30)).challenger,null)});
test('comparison excludes unmatched legacy forecasts',()=>{const d=compareModels([{forecast:m,result:{actual:0}},{forecast:{...m,challenger:null},result:{actual:0}}]);assert.equal(d.paired,1);assert.ok(d.brierImprovement>0);assert.equal(d.automaticPromotion,false)});
test('empty comparison and shared-source consensus are honest',()=>{assert.equal(compareModels([]).champion.brier,null);assert.equal(consensus(m,shadow).state,'agreement');assert.equal(consensus(m,shadow).independent,false)});
