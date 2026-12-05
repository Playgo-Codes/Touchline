import test from 'node:test';
import assert from 'node:assert/strict';
import {marketForecast,settleMarkets} from '../src/ledger.mjs';

// Mission §3: home, draw and away probabilities must total exactly 100%, and
// every market is evaluated independently (its own probability, its own pick,
// its own qualification gate — never derived from the team recommendation).
const base={home:'Home FC',away:'Away FC',status:'upcoming',probs:[0.45,0.30,0.25],btts:0.62,over25:0.55,games:[8,9],verification:{passed:true},recommendation:{qualifies:true}};

test('one-X-two probabilities total exactly 100% and are served verbatim',()=>{
 const m=marketForecast(base);
 assert.ok(m.oneXTwo);
 assert.equal(m.oneXTwo.probabilities.reduce((a,b)=>a+b,0),1);
 assert.deepEqual(m.oneXTwo.probabilities,base.probs);
 assert.equal(m.oneXTwo.pick,0);
 // A tie in the maximum is not silently broken into a pick.
 const tied=marketForecast({...base,probs:[0.375,0.25,0.375]});
 assert.equal(tied.oneXTwo.pick,null);
});

test('binary markets carry complementary yes/no probabilities that sum to 1',()=>{
 const m=marketForecast(base);
 for(const market of ['btts','over25']){
  assert.ok(m[market],'market '+market+' must be present');
  assert.equal(m[market].probabilities.yes+m[market].probabilities.no,1);
  assert.ok(m[market].probability>=0&&m[market].probability<=1);
 }
 assert.equal(m.btts.pick,true);
 assert.equal(m.over25.pick,true);
 // A 50/50 market abstains instead of inventing an edge.
 const even=marketForecast({...base,btts:0.5});
 assert.equal(even.btts.pick,null);
});

test('each market settles independently of the team pick',()=>{
 const markets=marketForecast(base);
 const settled=settleMarkets(markets,1,1); // 1-1: draw, both scored, 2 goals
 assert.equal(settled.oneXTwo.actual,1);
 assert.equal(settled.oneXTwo.correct,false);
 assert.equal(settled.btts.actual,true);
 assert.equal(settled.btts.correct,true);
 assert.equal(settled.over25.actual,false);
 assert.equal(settled.over25.correct,false);
});

test('invalid probability vectors produce no markets rather than renormalised ones',()=>{
 for(const probs of [[0.5,0.4,0.3],[0.2,0.2,0.2],[0.5,-0.1,0.6]])
  assert.equal(marketForecast({...base,probs}).oneXTwo,null,'no silent renormalisation for '+probs);
});
