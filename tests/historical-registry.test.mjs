import test from 'node:test';
import assert from 'node:assert/strict';
import {feedLeagues} from '../src/live.mjs';
import {leagueProfile} from '../src/team-profile.mjs';
import {additionalChampions,premierLeagueChampions,bundesligaChampions,uefaSeasonChampions} from '../src/club-honours.mjs';
const registry={...additionalChampions,'Premier League':premierLeagueChampions,'Bundesliga':bundesligaChampions,'UEFA Champions League':uefaSeasonChampions};
const leaguesWithHonours=feedLeagues.filter(([league,code])=>registry[code==='caf.nations'?'AFCON':league]);
test('all supported competitions have unique source-attributed championship seasons',()=>{
 for(const [league,code] of leaguesWithHonours){
 const rows=registry[code==='caf.nations'?'AFCON':league];
 assert.ok(rows?.length,league);
 const seen=new Set();
 for(const row of rows){
 assert.ok(row.team?.trim(),league);
 assert.match(row.season,/^\d{4}(?:\/\d{2})?$/);
 assert.equal(new URL(row.source).protocol,'https:');
 assert.ok(!seen.has(row.season),league+' '+row.season);
 seen.add(row.season);
 }
 }
});
test('all historical championships survive standings provider outages',async()=>{
 const original=globalThis.fetch;
 globalThis.fetch=async()=>new Response(null,{status:503});
 try{
 for(const [league] of leaguesWithHonours){
 const response=await leagueProfile(new Request('https://test.invalid/league-profile?league='+encodeURIComponent(league)),{LIVE_CACHE:{get:async()=>null,put:async()=>{}}});
 assert.equal(response.status,200,league);
 const data=await response.json();
 assert.equal(data.standingsUnavailable,true,league);
 assert.ok(data.champions.length,league);
 }
 }finally{globalThis.fetch=original;}
});
