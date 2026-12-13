import test from 'node:test';
import assert from 'node:assert/strict';
import {enrichForecasts} from '../src/predictions.mjs';

// Regression: pool competitions with a verified policy status (UEFA Champions
// League, FA Cup, Saudi) must forecast through the pooled cross-competition
// book, NOT fall through to attachForecast's domestic-league gate
// ("Historical competition not supported").

const now=Date.parse('2026-12-01T00:00:00Z');
const kickoff=new Date(now+86400000).toISOString();

function poolHistory(league,teams='ABCDEF'){
 const names=teams.split('');
 const matches=[];
 let seq=0;
 for(let round=0;round<12;round++)for(let i=0;i<names.length;i++)for(let j=0;j<names.length;j++){
  if(i===j)continue;
  matches.push({league,date:new Date(now-(12*12*6-seq++)*2*86400000).toISOString().slice(0,10),home:names[i],away:names[j],homeGoals:seq%3===0?2:1,awayGoals:seq%4===0?1:0});
 }
 return {league,retrievedAt:new Date(now-3600000).toISOString(),source:'ESPN',matches};
}

function mockEnv(){
 const store=new Map();
 return {
  LIVE_CACHE:{
   get:async(key,type)=>{const value=store.get(key)??null;return type==='json'&&typeof value==='string'?JSON.parse(value):value;},
   put:async(key,value)=>{store.set(key,value);}
  },
  _store:store
 };
}

const uclFixture={league:'UEFA Champions League',home:'A',away:'B',provider:'ESPN',providerId:'2001',status:'upcoming',kickoff,homeProviderTeamId:'11',awayProviderTeamId:'22'};
const faFixture={league:'FA Cup',home:'C',away:'D',provider:'ESPN',providerId:'2002',status:'upcoming',kickoff,homeProviderTeamId:'33',awayProviderTeamId:'44'};

test('verified pool competitions route through the pooled forecast, not the domestic gate',async()=>{
 const env=mockEnv();
 env._store.set('expanded-history:UEFA Champions League',JSON.stringify(poolHistory('UEFA Champions League')));
 env._store.set('expanded-history:FA Cup',JSON.stringify(poolHistory('FA Cup')));
 const out=await enrichForecasts([uclFixture,faFixture],env,now);
 const ucl=out.find(m=>m.league==='UEFA Champions League');
 const fa=out.find(m=>m.league==='FA Cup');
 assert.equal(ucl.analysisPending,false,'UCL forecast must not be pending: '+ucl.predictionReason);
 assert.notEqual(ucl.predictionReason,'Historical competition not supported');
 assert.equal(ucl.model,'ensemble-v2');
 assert.equal(ucl.ensembleMode,'pool');
 assert.equal(ucl.forecastStatus,'verified');
 assert.equal(ucl.verification.passed,true,'UCL verification must pass under policy-v3');
 assert.ok(Math.abs(ucl.probs.reduce((a,b)=>a+b,0)-1)<1e-12);
 assert.equal(fa.analysisPending,false,'FA Cup forecast must not be pending: '+fa.predictionReason);
 assert.equal(fa.model,'ensemble-v2');
 assert.equal(fa.ensembleMode,'pool');
 assert.equal(fa.verification.passed,true,'FA Cup verification must pass under policy-v3');
});

test('experimental pool competitions keep pool forecasts with blocked verification',async()=>{
 const env=mockEnv();
 env._store.set('expanded-history:UEFA Europa League',JSON.stringify(poolHistory('UEFA Europa League')));
 const elFixture={league:'UEFA Europa League',home:'A',away:'B',provider:'ESPN',providerId:'2003',status:'upcoming',kickoff,homeProviderTeamId:'11',awayProviderTeamId:'22'};
 const out=await enrichForecasts([elFixture],env,now);
 const el=out[0];
 assert.equal(el.analysisPending,false);
 assert.notEqual(el.predictionReason,'Historical competition not supported');
 assert.equal(el.model,'ensemble-v2');
 assert.equal(el.ensembleMode,'pool');
 assert.equal(el.forecastStatus,'experimental');
 assert.equal(el.verification.passed,false,'experimental competitions never pass verification');
});

test('pool competitions without evidence are labelled not recorded, never shown as model odds',async()=>{
 const env=mockEnv();
 const out=await enrichForecasts([uclFixture],env,now);
 const ucl=out[0];
 assert.equal(ucl.evidenceTier,'not-recorded');
 assert.equal(ucl.analysisPending,true);
 assert.equal(ucl.probs,null,'no unverified probabilities');
 assert.equal(ucl.recommendation,null);
 assert.match(ucl.predictionReason,/^Not recorded/);
});


test('forecast calculation failures never return baseline odds',async()=>{
 const env=mockEnv();
 // Use malformed domestic history to trigger the per-fixture calculation catch.
 const domestic={...uclFixture,league:'Premier League'};
 env._store.set('history:Premier League:2026',{league:'Premier League',retrievedAt:new Date(now-3600000).toISOString(),matches:[null]});
 const [out]=await enrichForecasts([domestic],env,now);
 assert.equal(out.evidenceTier,'not-recorded');
 assert.equal(out.probs,null);
 assert.equal(out.recommendation,null);
 assert.equal(out.verification.passed,false);
});
