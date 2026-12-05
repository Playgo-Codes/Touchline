import test from 'node:test';
import assert from 'node:assert/strict';
import {providerRetryAt} from '../src/live.mjs';
test('adaptive cooldown protects failing providers',()=>{assert.equal(providerRetryAt({status:503},null,0),null);assert.equal(Date.parse(providerRetryAt({status:503},{consecutiveFailures:1},0)),240000);assert.equal(Date.parse(providerRetryAt({status:401},null,0)),300000);assert.equal(Date.parse(providerRetryAt({status:429,retryAfterMs:3600000},null,0)),3600000);assert.equal(providerRetryAt({ok:true},{consecutiveFailures:9},0),null);assert.equal(providerRetryAt({status:404},{consecutiveFailures:9},0),null);});
