import test from 'node:test';
import assert from 'node:assert/strict';
import {promotionReview,modelPolicy} from '../src/model-policy.mjs';
const candidate={model:'h2h-shadow-v1',paired:120,relativeLogLossGain:.02,brierImprovement:.01};
test('holdout required',()=>assert.equal(promotionReview(candidate).eligibleForManualReview,false));
test('qualified candidate only enters manual review',()=>{const r=promotionReview({...candidate,futureHoldoutValidated:true});assert.equal(r.eligibleForManualReview,true);assert.equal(r.automaticPromotion,false);assert.equal(r.activeModel,modelPolicy.production)});
test('unknown model rejected',()=>assert.equal(promotionReview({...candidate,model:'unknown',futureHoldoutValidated:true}).eligibleForManualReview,false));
