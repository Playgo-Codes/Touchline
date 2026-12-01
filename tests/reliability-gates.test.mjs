import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLive,mergeLive,liveFeed,feedLeagues} from '../src/live.mjs';
import {assertMatchShape} from './helpers/match-shape.mjs';

// R3 — kickoff time alone must NEVER mark a match live or finished.
test('R3: past kickoff with provider STATUS_SCHEDULED stays upcoming',()=>{
  const past=new Date(Date.now()-3600000).toISOString();
  const ev={id:'1',date:past,competitions:[{status:{type:{name:'STATUS_SCHEDULED',state:'pre'}},competitors:[{homeAway:'home',team:{displayName:'A'}},{homeAway:'away',team:{displayName:'B'}}]}]};
  const [m]=parseLive({events:[ev]},'Premier League');
  assert.ok(m,'event should parse');
  assert.equal(m.status,'upcoming','past kickoff but provider says pre/scheduled -> upcoming');
  assert.equal(m.score,undefined,'unconfirmed match must not carry a score');
  assertMatchShape(m);
});

test('R3: mergeLive never promotes a stale upcoming match to live/finished',()=>{
  const past=new Date(Date.now()-3600000).toISOString();
  const g={league:'Premier League',home:'A',away:'B',kickoff:past,providerId:'1',status:'upcoming',stale:true};
  const [m]=mergeLive([],{games:[g]});
  assert.notEqual(m.status,'live','stale upcoming must not become live');
  assert.notEqual(m.status,'finished','stale upcoming must not become finished');
});

// R4 — malformed provider events are dropped, never thrown to the top level.
test('R4: malformed events are dropped without throwing',()=>{
  const out=parseLive({events:[null,{},{"id":"x"},{competitions:[]}]},'Premier League');
  assert.equal(out.length,0,'every malformed event is dropped');
});

test('R4: a well-formed event still parses through the same path',()=>{
  const ev={id:'1',date:'2026-11-30T00:00:00Z',competitions:[{status:{type:{state:'in'}},competitors:[{homeAway:'home',team:{displayName:'A'},score:'1'},{homeAway:'away',team:{displayName:'B'},score:'0'}]}]};
  const [m]=parseLive({events:[ev]},'La Liga');
  assert.equal(m.status,'live');
  assertMatchShape(m);
});

// R2 — feed payload surfaces a top-level stale flag on partial provider failure.
test('R2: feed sets stale=true and staleReason on partial provider failure',async()=>{
  const old=globalThis.fetch;let saved;
  const env={LIVE_CACHE:{get:async()=>saved,put:async(k,v)=>{saved=JSON.parse(v)}}};
  globalThis.fetch=async url=>{
    if(url.includes('/eng.1/'))return new Response('',{status:503});
    return Response.json({events:[{id:'1',date:'2026-11-30T00:00:00Z',competitions:[{status:{type:{state:'in'}},competitors:[{homeAway:'home',team:{displayName:'A'},score:'1'},{homeAway:'away',team:{displayName:'B'},score:'0'}]}]}]});
  };
  try{
    const feed=await liveFeed(env,true);
    assert.equal(feed.state,'degraded');
    assert.equal(feed.stale,true,'top-level stale flag must be set on partial failure');
    assert.equal(typeof feed.staleReason,'string','staleReason must be a string');
    assert.equal(feed.staleReason,'partial-provider-failure');
  }finally{globalThis.fetch=old}
});

test('R2: feed sets stale=false when all providers succeed',async()=>{
  const old=globalThis.fetch;let saved;
  const env={LIVE_CACHE:{get:async()=>saved,put:async(k,v)=>{saved=JSON.parse(v)}}};
  globalThis.fetch=async ()=>Response.json({events:[{id:'1',date:'2026-11-30T00:00:00Z',competitions:[{status:{type:{state:'in'}},competitors:[{homeAway:'home',team:{displayName:'A'},score:'1'},{homeAway:'away',team:{displayName:'B'},score:'0'}]}]}]});
  try{
    const feed=await liveFeed(env,true);
    assert.equal(feed.state,'online');
    assert.equal(feed.stale,false);
    assert.equal(feed.staleReason,null);
  }finally{globalThis.fetch=old}
});
