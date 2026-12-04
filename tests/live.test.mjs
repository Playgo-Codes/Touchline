import test from 'node:test';
import assert from 'node:assert/strict';
import {feedFreshness,mergeLive,liveFeed,feedLeagues,parseLive} from '../src/live.mjs';

test('expired feed is not presented as live',()=>{
 const feed=feedFreshness({checkedAt:new Date(Date.now()-151000).toISOString(),online:true,games:[{status:'live'}],providers:[{online:true}]});
 assert.equal(feed.state,'stale');assert.equal(feed.online,false);assert.equal(feed.games[0].stale,true);assert.equal(feed.providers[0].online,false);
});
test('stage metadata does not invent neutral-site evidence',()=>{
 const event={id:'1',date:'2026-11-30T00:00:00Z',season:{year:2026,slug:'league-phase'},competitions:[{status:{type:{name:'STATUS_SCHEDULED',state:'pre'}},competitors:[{homeAway:'home',team:{id:'10',displayName:'Home'}},{homeAway:'away',team:{id:'20',displayName:'Away'}}]}]};
 const [match]=parseLive({events:[event]},'UEFA Champions League');
 assert.equal(match.stage,'league-phase');
 assert.equal(match.neutralSite,null);
 assert.equal(match.homeProviderTeamId,'10');
 assert.equal(match.awayProviderTeamId,'20');
 event.competitions[0].neutralSite=false;
 assert.equal(parseLive({events:[event]},'UEFA Champions League')[0].neutralSite,false);
});
test('stale live match becomes unknown and duplicates are removed',()=>{
 const g={league:'La Liga',home:'A',away:'B',kickoff:'2026-11-30T00:00:00Z',providerId:'1',status:'live',stale:true};
 const matches=mergeLive([],{games:[g,g]});assert.equal(matches.length,1);assert.equal(matches[0].status,'unknown');
});
test('live refresh without team IDs preserves provider-verified fixture IDs',()=>{
 const previous={league:'Premier League',home:'Hull City',away:'Nottingham Forest',kickoff:'2026-12-02T19:30:00Z',providerId:'401879220',status:'upcoming',homeProviderTeamId:'306',awayProviderTeamId:'393'};
 const refreshed={...previous,homeProviderTeamId:null,awayProviderTeamId:null};
 const [match]=mergeLive([previous],{games:[refreshed]});
 assert.equal(match.homeProviderTeamId,'306');
 assert.equal(match.awayProviderTeamId,'393');
});
test('public cold cache does not call providers',async()=>{
 const old=globalThis.fetch;globalThis.fetch=()=>{throw Error('unexpected provider request')};
 try{const feed=await liveFeed({LIVE_CACHE:{get:async()=>null}});assert.equal(feed.state,'waiting')}finally{globalThis.fetch=old}
});
test('concurrent refresh, partial outage and recovery',async()=>{
 const old=globalThis.fetch;let calls=0,historyCalls=0,fail=false,saved;
 const env={LIVE_CACHE:{get:async()=>saved,put:async(k,v)=>{saved=JSON.parse(v)}}};
 globalThis.fetch=async url=>{calls++;const historical=new URL(url).searchParams.has('dates');if(historical)historyCalls++;if(fail&&!historical&&url.includes('/eng.1/'))return new Response('',{status:503});
 return Response.json({events:[{id:'1',date:'2026-11-30T00:00:00Z',competitions:[{status:{type:{state:'in'}},competitors:[{homeAway:'home',team:{displayName:'A'},score:'1'},{homeAway:'away',team:{displayName:'B'},score:'0'}]}]}]})};
 try{
 const [a,b]=await Promise.all([liveFeed(env,true),liveFeed(env,true)]);assert.equal(calls,feedLeagues.length+1);assert.equal(historyCalls,1);assert.equal(a.providers.length,feedLeagues.length);assert.deepEqual(a,b);assert.equal(a.persisted,true);
 fail=true;const degraded=await liveFeed(env,true);assert.equal(degraded.state,'online');assert.equal(degraded.providers.find(p=>p.league==='Premier League').online,false);assert.equal(degraded.games.find(g=>g.league==='Premier League').stale,true);
 fail=false;const recovered=await liveFeed(env,true);assert.equal(recovered.state,'online');assert.equal(recovered.games.every(g=>!g.stale),true);assert.equal(degraded.historyRecovery.ok,degraded.historyRecovery.league!=='Premier League');const expectedHistory=degraded.historyRecovery.league==='Premier League'?2:3;assert.equal(historyCalls,expectedHistory);assert.equal(calls,3*feedLeagues.length+2+expectedHistory);
 }finally{globalThis.fetch=old}
});
