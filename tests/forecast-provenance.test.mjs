import test from 'node:test';
import assert from 'node:assert/strict';
import {enrichForecasts} from '../src/predictions.mjs';
import {snapshot} from '../src/ledger.mjs';
const now=Date.parse('2026-12-01T00:00:00Z');
const fixture={league:'Unsupported test competition',providerId:'123',home:'Home',away:'Away',status:'upcoming',kickoff:new Date(now+3600000).toISOString(),runtimeSourceFingerprint:'c'.repeat(64),modelCompatibilityFingerprint:'d'.repeat(64)};
const env={LIVE_CACHE:{get:async()=>null}};
const provenance={runtimeSourceFingerprint:'a'.repeat(64),modelCompatibilityFingerprint:'b'.repeat(64)};
test('newly calculated forecast receives generation identity and ledger preserves it',async()=>{
 const [forecast]=await enrichForecasts([fixture],env,now,provenance);
 assert.equal(forecast.runtimeSourceFingerprint,provenance.runtimeSourceFingerprint);
 assert.equal(forecast.modelCompatibilityFingerprint,provenance.modelCompatibilityFingerprint);
 const recorded=snapshot(forecast,now+1000);
 assert.ok(recorded);
 assert.equal(recorded.runtimeSourceFingerprint,provenance.runtimeSourceFingerprint);
 assert.equal(recorded.modelCompatibilityFingerprint,provenance.modelCompatibilityFingerprint);
});
test('calculation without generation identity clears inherited identity',async()=>{
 const [forecast]=await enrichForecasts([fixture],env,now);
 assert.equal(forecast.runtimeSourceFingerprint,null);
 assert.equal(forecast.modelCompatibilityFingerprint,null);
 const recorded=snapshot(forecast,now+1000);
 assert.ok(recorded);
 assert.equal(recorded.modelCompatibilityFingerprint,null);
});
test('ledger does not invent provenance for legacy records',()=>{
 const recorded=snapshot({...fixture,runtimeSourceFingerprint:undefined,modelCompatibilityFingerprint:undefined,probs:[.5,.25,.25],verification:{passed:true}},now);
 assert.ok(recorded);
 assert.equal(recorded.runtimeSourceFingerprint,null);
 assert.equal(recorded.modelCompatibilityFingerprint,null);
});
