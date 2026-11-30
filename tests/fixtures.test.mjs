import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureURL,syncFixtures,fixtureFeed,reconcileFixtures} from '../src/fixtures.mjs';
test('fixture range uses hyphen and fourteen days',()=>assert.match(fixtureURL('eng.1',Date.UTC(2026,10,30)),/dates=20261130-20261214/));
test('fixture failure preserves live cache',async()=>{
 const map=new Map([['scoreboard',{online:true}]]);
 const env={LIVE_CACHE:{get:async k=>map.get(k),put:async(k,v)=>map.set(k,JSON.parse(v))}};
 await syncFixtures(env,Date.UTC(2026,10,30),async()=>({ok:false,status:400}));
 assert.equal(map.get('scoreboard').online,true);
 const f=await fixtureFeed(env,Date.UTC(2026,10,30));
 assert.equal(f.providers.filter(p=>p.lastError==='HTTP 400').length,1);
});
test('live score takes precedence over fixture',()=>{
 const g={league:'Serie A',home:'Lecce',away:'Atalanta',providerId:'1',kickoff:'2026-12-01T20:00:00Z',status:'upcoming'};
 const result=reconcileFixtures([],{games:[g]},{games:[{...g,status:'live',score:[1,0]}]});
 assert.equal(result.length,1);assert.equal(result[0].status,'live');
});
