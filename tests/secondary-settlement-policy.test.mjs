import test from 'node:test';
import assert from 'node:assert/strict';
import {authorizeSecondarySettlement as authorize} from '../src/secondary-settlement-policy.mjs';
const m={league:'Premier League',providerId:'1',home:'A',away:'B',kickoff:'2026-12-01T12:00:00Z'};
const r={...m,primaryId:'1',source:'football-data.org',state:'candidate',score:[2,1]};
const p={...m,provider:'ESPN',status:'finished',stale:false,regulationFinal:true,score:[2,1]};
const now=Date.parse('2026-12-02');
test('requires independent final agreement',()=>{assert.equal(authorize(m,r,p,now).authorized,true);for(const x of [null,{...p,stale:true},{...p,score:[1,2]},{...p,providerId:'2'},{...p,regulationFinal:false}])assert.equal(authorize(m,r,x,now).authorized,false);assert.equal(authorize(m,{...r,state:'conflict'},p,now).authorized,false);});
