import test from 'node:test';import assert from 'node:assert/strict';import {parseLive} from '../src/live.mjs';
const payload=(type,displayClock)=>({events:[{id:'1',date:'2026-12-13T20:00:00Z',competitions:[{status:{type,displayClock},competitors:[{homeAway:'home',team:{displayName:'A'}},{homeAway:'away',team:{displayName:'B'}}]}]}]});
test('scheduled date has no minute',()=>assert.equal(parseLive(payload({name:'STATUS_SCHEDULED',state:'pre',detail:'Dec 13'}),'La Liga')[0].minute,null));
test('live clock retains minute',()=>assert.equal(parseLive(payload({name:'STATUS_IN_PROGRESS',state:'in'},'45+2\''),'La Liga')[0].minute,45));
