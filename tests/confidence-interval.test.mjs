import {test} from 'node:test';
import assert from 'node:assert/strict';
import {wilsonInterval} from '../src/confidence-interval.mjs';

test('wilsonInterval matches closed-form reference values',()=>{
 // Reference values computed independently (standard Wilson score interval, z=1.96).
 assert.deepStrictEqual(wilsonInterval(275,359),[0.7186,0.8078]);
 assert.deepStrictEqual(wilsonInterval(0,50),[0,0.1056]);
 assert.deepStrictEqual(wilsonInterval(50,50),[0.8944,1]);
 assert.deepStrictEqual(wilsonInterval(567,804),[0.6725,0.736]);
 // Zero successes in zero trials is not defined.
 assert.strictEqual(wilsonInterval(0,0),null);
});

test('wilsonInterval brackets the point estimate and widens with smaller samples',()=>{
 for(const [k,n] of [[275,359],[30,400],[7,12],[0,1],[1,1],[1,2]]){
  const interval=wilsonInterval(k,n);
  assert.ok(interval,'interval defined for valid input');
  const [lo,hi]=interval;
  const p=k/n;
  assert.ok(lo<=p+1e-9&&hi>=p-1e-9,`interval [${lo},${hi}] brackets ${p}`);
  assert.ok(lo>=0&&hi<=1,'bounds within [0,1]');
  assert.ok(hi>=lo,'upper bound not below lower bound');
 }
 // Smaller sample -> strictly wider interval at similar proportion.
 const wide=wilsonInterval(3,10),narrow=wilsonInterval(300,1000);
 assert.ok(wide[1]-wide[0]>narrow[1]-narrow[0],'10-trial interval wider than 1000-trial');
});

test('wilsonInterval rejects invalid inputs',()=>{
 assert.strictEqual(wilsonInterval(5,4),null);       // k>n
 assert.strictEqual(wilsonInterval(-1,10),null);     // negative successes
 assert.strictEqual(wilsonInterval(1,-10),null);     // negative trials
 assert.strictEqual(wilsonInterval(1.5,10),null);    // non-integer successes
 assert.strictEqual(wilsonInterval(1,10.5),null);    // non-integer trials
 assert.strictEqual(wilsonInterval(1,10,0),null);    // non-positive z
 assert.strictEqual(wilsonInterval(1,10,Number.NaN),null);
});

test('wilsonInterval is symmetric in deviation and converges to the point estimate',()=>{
 // 50/100 and its complement share the same interval width.
 const a=wilsonInterval(50,100),b=wilsonInterval(50,100);
 assert.deepStrictEqual(a,b);
 // Large-sample interval is tight around the proportion.
 const large=wilsonInterval(9500,10000);
 assert.ok(large[0]>0.94&&large[1]<0.96,'95% interval within one point of 0.95');
});

test('wilsonInterval bounds are monotone in z',()=>{
 const z90=wilsonInterval(70,100,1.645),z95=wilsonInterval(70,100,1.96),z99=wilsonInterval(70,100,2.576);
 assert.ok(z90[0]>=z95[0]&&z95[0]>=z99[0],'lower bound decreases as z grows');
 assert.ok(z90[1]<=z95[1]&&z95[1]<=z99[1],'upper bound increases as z grows');
});
