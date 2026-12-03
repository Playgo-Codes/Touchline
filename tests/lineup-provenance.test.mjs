import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIntelligence} from '../src/match-intelligence.mjs';
const roster=()=>Array.from({length:11},(_,i)=>({athlete:{id:String(i+1),displayName:'Player '+i},starter:true}));
const fixtureTeams=[{team:{id:'42'}},{team:{id:'43'}}];
test('complete provider lineup retains IDs without claiming independent confirmation',()=>{
 const result=parseIntelligence({header:{competitions:[{competitors:fixtureTeams}]},rosters:[{team:{id:'42',displayName:'Home'},roster:roster()},{team:{id:'43',displayName:'Away'},roster:roster().map((p,i)=>({...p,athlete:{...p.athlete,id:String(i+20)}}))}]});
 assert.equal(result.players.teams[0].teamId,'42');
 assert.equal(result.players.teams[0].players[0].playerId,'1');
 assert.equal(result.lineups.evidence[0].state,'provider-reported');
 assert.equal(result.lineups.evidence[0].confirmation,'not-independently-confirmed');
 assert.equal(result.lineups.state,'available');
});
test('duplicate or missing starter IDs cannot establish complete lineup evidence',()=>{
 const players=roster();players[1].athlete.id='1';
 const result=parseIntelligence({header:{competitions:[{competitors:fixtureTeams}]},rosters:[{team:{id:'42',displayName:'Home'},roster:players}]});
 assert.equal(result.lineups.evidence[0].state,'incomplete');
 assert.equal(result.coverage.suspensionState,'unavailable');
 assert.equal(result.coverage.usedInProbability,false);
});
test('rosters assigned to a different match team cannot become verified lineups',()=>{
 const result=parseIntelligence({header:{competitions:[{competitors:fixtureTeams}]},rosters:[{team:{id:'99',displayName:'Other team'},roster:roster()}]});
 assert.equal(result.lineups.evidence[0].state,'team-identity-unverified');
 assert.equal(result.lineups.state,'partial');
 assert.equal(result.coverage.rosterTeams,0);
});
