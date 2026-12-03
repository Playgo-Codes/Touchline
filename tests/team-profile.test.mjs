import test from 'node:test';
import assert from 'node:assert/strict';
import {teamProfile,leagueProfile,profileHistory} from '../src/team-profile.mjs';
const req=(path,q)=>new Request('https://example.test/'+path+'?'+new URLSearchParams(q));
const league='Premier League';
test('profile APIs reject invalid identities before accessing storage',async()=>{
 assert.equal((await teamProfile(req('team-profile',{league,id:'../bad'}),{})).status,400);
 assert.equal((await leagueProfile(req('league-profile',{league:'invalid'}),{})).status,400);
 assert.equal((await profileHistory(req('profile-history',{league,id:'bad'}),{})).status,400);
});
test('history excludes conflicts, missing provenance and unrelated teams',async()=>{
 const base={league,date:'2024-01-01',home:'A',away:'B',homeProviderTeamId:'1',awayProviderTeamId:'2',homeGoals:2,awayGoals:1,provenance:{provider:'ESPN'}};
 const env={LIVE_CACHE:{get:async k=>k.startsWith('expanded')?{matches:[{...base,providerId:'1'},{...base,providerId:'2'},{...base,providerId:'2',homeGoals:3},{...base,providerId:'3',provenance:null},{...base,providerId:'4',homeProviderTeamId:'3'}]}:null}};
 const result=await (await profileHistory(req('profile-history',{league,id:'1'}),env)).json();
 assert.equal(result.matchCount,1);assert.equal(result.conflicts,1);assert.equal(result.years['2024'],1);
});
test('cached provider response avoids external request',async()=>{
 const cached={id:'1',players:[]};const env={LIVE_CACHE:{get:async()=>cached}};
 assert.deepEqual(await (await teamProfile(req('team-profile',{league,id:'1'}),env)).json(),cached);
});
