import test from 'node:test';
import assert from 'node:assert/strict';
import {readTeamRank} from '../src/rank-feed.mjs';
import {readPlayerRank} from '../src/player-rank-feed.mjs';
import {feedLeagues} from '../src/live.mjs';

test('current domestic source ranks teams without conflating names with ESPN IDs',async()=>{
 const league='Premier League',matches=Array.from({length:10},(_,i)=>({league,season:2026,date:'2026-08-'+String(i+10),home:'Arsenal',away:'Chelsea',homeGoals:2,awayGoals:1,provenance:{provider:'football-data.co.uk',recordId:String(i)}}));
 const cache={get:async key=>key==='history:'+league+':2026'?{matches}:null};
 const r=await readTeamRank(new Request('https://test/team-rank?league=Premier%20League'),{LIVE_CACHE:cache},Date.UTC(2026,11,3));
 const p=await r.json();assert.equal(p.provider,'football-data.co.uk');assert.equal(p.teams[0].rank,1);assert.equal(p.teams[0].played,10);assert.equal(p.teams[0].id,'football-data:Arsenal');
});
test('all-competition player rankings use bulk reads and retain the configured competition scope',async()=>{
 const calls=[];const cache={get:async keys=>{assert.ok(Array.isArray(keys));calls.push(keys);return new Map(keys.map(k=>[k,null]));}};
 const response=await readPlayerRank(new Request('https://test/player-rank'),{LIVE_CACHE:cache});
 assert.equal(response.status,200);assert.equal((await response.json()).requestedCompetitions,feedLeagues.length);assert.equal(calls.length,2);
});
test('global team ranks combine competition samples before applying eligibility and isolate seasons',async()=>{
 const {globalTeamStandings}=await import('../src/global-team-rank.mjs');
 const team={id:'123',name:'Club',played:6,wins:4,draws:1,losses:1,gf:10,ga:4};
 const snapshot={from:'2026-07-01T00:00:00Z',league:'Premier League',teams:[team]};
 const result=globalTeamStandings([snapshot,{...snapshot,league:'FA Cup'},snapshot,{...snapshot,league:'Old',from:'2025-07-01'}],[],Date.UTC(2026,11,4));
 assert.equal(result.covered,2);assert.equal(result.teams.length,1);assert.equal(result.teams[0].played,12);assert.equal(result.teams[0].rank,1);
});
test('player match log joins only player event statistics to dated matches',async()=>{
 const {parsePlayerLog}=await import('../src/team-profile.mjs');
 const event={gameDate:'2026-12-01',opponent:{displayName:'Opponent'},score:'1-0',gameResult:'W'};
 const row={eventId:'1',stats:['0','1']};
 const result=parsePlayerLog({names:['goalAssists','totalGoals'],events:{1:event,2:event},seasonTypes:[{categories:[{events:[row,row,{eventId:'3'}]}]}]});
 assert.deepEqual(result.rows,[{date:'2026-12-01',opponent:'Opponent',result:'W',score:'1-0',goals:'1',assists:'0'}]);
});
