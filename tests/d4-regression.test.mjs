import test from 'node:test';
import assert from 'node:assert/strict';
import {detectEvents} from '../src/push-events.mjs';
import {fetchCompetitionHistory} from '../src/competition-history.mjs';
test('push state survives temporary missing fixtures',()=>{
 const now=Date.parse('2026-12-01T12:00:00Z');
 const m={league:'Premier League',providerId:'123',home:'A',away:'B',kickoff:new Date(now+600000).toISOString(),status:'upcoming'};
 const first=detectEvents([m],{},now);
 assert.equal(first.events.length,1);
 const missing=detectEvents([],first.next,now+60000);
 const restored=detectEvents([m],missing.next,now+120000);
 assert.equal(restored.events.length,0);
});
test('invalid historical payload cannot advance collection',async()=>{
 const result=await fetchCompetitionHistory('CAF Champions League','20261129','20261129',{fetcher:async()=>Response.json({error:'unavailable'})});
 assert.equal(result.state,'partial');
 assert.equal(result.dateResults[0].state,'failed');
 assert.equal(result.matches.length,0);
});
test('valid empty historical payload remains empty',async()=>{
 const result=await fetchCompetitionHistory('CAF Champions League','20261129','20261129',{fetcher:async()=>Response.json({events:[]})});
 assert.equal(result.state,'empty');
 assert.equal(result.matches.length,0);
 assert.equal(result.modelEnabled,false);
});
