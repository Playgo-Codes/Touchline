import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIntelligence,fetchIntelligence} from '../src/match-intelligence.mjs';
import {headToHead,verifyForecast} from '../src/evidence.mjs';
test('missing provider data is unavailable rather than invented',()=>{const r=parseIntelligence({});for(const k of ['players','lineups','injuries','tactical'])assert.equal(r[k].state,'unavailable')});
test('provider identity mismatch is rejected',async()=>{await assert.rejects(fetchIntelligence('La Liga','123',async()=>Response.json({header:{id:'456'}})),/identity/);});
test('valid provider roster is parsed without assuming injuries',async()=>{const r=await fetchIntelligence('La Liga','123',async()=>Response.json({header:{id:'123',competitions:[{competitors:[{team:{id:'10'}},{team:{id:'20'}}]}]},rosters:[{team:{id:'10',displayName:'A'},roster:[{athlete:{id:'100',displayName:'Player A'},starter:true}]}]}));assert.equal(r.players.teams[0].players[0].name,'Player A');assert.equal(r.injuries.state,'unavailable')});
test('historical meetings exclude future and duplicate results',()=>{const row={league:'La Liga',date:'2026-10-01',home:'A',away:'B',homeGoals:2,awayGoals:1};assert.equal(headToHead([row,row,{...row,date:'2026-12-01'}],'A','B',Date.UTC(2026,10,30)).length,1)});
test('verification rejects stale and invalid forecast',()=>{const now=Date.UTC(2026,10,30);const m={status:'upcoming',kickoff:new Date(now+86400000).toISOString(),model:'venue-poisson-v1',probs:[.6,.2,.2],games:[5,5],historyDate:new Date(now).toISOString()};assert.equal(verifyForecast(m,now).passed,true);assert.equal(verifyForecast({...m,probs:[.8,.4,.2]},now).passed,false);assert.equal(verifyForecast({...m,stale:true},now).passed,false)});
