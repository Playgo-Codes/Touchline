import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recalibrateDraw} from '../src/ensemble-engine.mjs';

const sum=xs=>xs.reduce((a,b)=>a+b,0);

test('recalibrateDraw leaves probabilities unchanged for factor 1 or invalid input',()=>{
 const probs=[0.45,0.28,0.27];
 assert.deepStrictEqual(recalibrateDraw(probs,1),probs);
 assert.deepStrictEqual(recalibrateDraw(probs,0),probs);
 assert.deepStrictEqual(recalibrateDraw(probs,-1),probs);
 assert.deepStrictEqual(recalibrateDraw(probs,Number.NaN),probs);
 assert.deepStrictEqual(recalibrateDraw(null,1.1),null);
 assert.deepStrictEqual(recalibrateDraw([0.5,0.5],1.1),[0.5,0.5]);
 assert.deepStrictEqual(recalibrateDraw([0.3,0.4,0.28],1.5),[0.3,0.4,0.28]); // invalid: does not sum to 1
});

test('recalibrateDraw inflates the draw probability and keeps the sum at exactly 1',()=>{
 const probs=[0.45,0.28,0.27];
 const out=recalibrateDraw(probs,1.2);
 assert.ok(Array.isArray(out)&&out.length===3);
 assert.ok(Math.abs(sum(out)-1)<1e-12,'sums to exactly 1');
 assert.ok(out[1]>probs[1],'draw probability inflated');
 assert.ok(out[0]<probs[0]&&out[2]<probs[2],'team probabilities reduced proportionally');
 // Redistribution is proportional: the home/away ratio is preserved.
 const ratioBefore=probs[0]/probs[2];
 const ratioAfter=out[0]/out[2];
 assert.ok(Math.abs(ratioBefore-ratioAfter)<1e-9,'proportional redistribution');
});

test('recalibrateDraw scales the effect by closeness (no inflation for lopsided matches)',()=>{
 const even=[0.35,0.30,0.35];
 const lopsided=[0.85,0.12,0.03];
 const evenOut=recalibrateDraw(even,1.4);
 const lopsidedOut=recalibrateDraw(lopsided,1.4);
 const evenGrowth=evenOut[1]/even[1];
 const lopsidedGrowth=lopsidedOut[1]/lopsided[1];
 assert.ok(Math.abs(evenGrowth-1.4)<1e-9,'full factor at full closeness');
 assert.ok(lopsidedGrowth<evenGrowth,'damped effect for lopsided matches');
 // Lopsided closeness = 1-0.82 = 0.18 -> applied = 1+0.4*0.18
 assert.ok(Math.abs(lopsidedGrowth-(1+0.4*0.18))<1e-9,'closeness-weighted application');
});

test('recalibrateDraw rejects degenerate outcomes instead of fabricating',()=>{
 // A draw probability of exactly 0 cannot be inflated.
 const out=recalibrateDraw([0.6,0,0.4],1.5);
 assert.deepStrictEqual(out,[0.6,0,0.4]);
 // Factor that would push the draw to 1 or beyond is rejected.
 const out2=recalibrateDraw([0.34,0.33,0.33],1e9);
 assert.deepStrictEqual(out2,[0.34,0.33,0.33]);
});
