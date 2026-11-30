import test from 'node:test';
import assert from 'node:assert/strict';
import {promotionReview,modelPolicy} from '../src/model-policy.mjs';
const candidate={model:'h2h-shadow-v1',paired:1000,relativeLogLossGain:.02,brierImprovement:.01,pairedLogLossGainLower95:.001,competitionValidated:true,futureHoldoutValidated:true};
test('qualified candidate only enters manual review',()=>{const r=promotionReview(candidate);assert.equal(r.eligibleForManualReview,true);assert.equal(r.automaticPromotion,false);assert.equal(r.activeModel,modelPolicy.production)});
for(const [name,patch] of [
 ['holdout required',{futureHoldoutValidated:false}],
 ['competition validation required',{competitionValidated:false}],
 ['unknown model rejected',{model:'unknown'}],
 ['old sample threshold rejected',{paired:120}],
 ['below sample boundary rejected',{paired:999}],
 ['relative improvement required',{relativeLogLossGain:.019}],
 ['Brier improvement required',{brierImprovement:0}],
 ['positive confidence bound required',{pairedLogLossGainLower95:0}],
 ['missing confidence bound rejected',{pairedLogLossGainLower95:undefined}]
])test(name,()=>{const r=promotionReview({...candidate,...patch});assert.equal(r.eligibleForManualReview,false);assert.equal(r.automaticPromotion,false);assert.equal(r.activeModel,modelPolicy.production)});
