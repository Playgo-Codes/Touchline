import {test} from 'node:test';
import assert from 'node:assert/strict';
import {frontier,frontierSummary,FRONTIER_COVERAGE_LEVELS} from '../src/optimization-frontier.mjs';

// Synthetic predictions: top 10% (highest probability) all correct, the rest ~50%.
// Accuracy degrades as coverage rises — a realistic monotone-ish frontier.
const degraded=[];
for(let i=0;i<1000;i++){
 degraded.push({probability:0.95-i*0.0005, correct:i<100?true:(i%2===0)});
}
// Synthetic predictions where the top 90% are all correct -> joint target reachable.
const reach=[];
for(let i=0;i<1000;i++){
 reach.push({probability:0.95-i*0.0001, correct:i<900});
}

test('frontier sweeps all 13 coverage levels',()=>{
 const pts=frontier(degraded);
 assert.equal(pts.length,FRONTIER_COVERAGE_LEVELS.length);
 assert.deepEqual(FRONTIER_COVERAGE_LEVELS,[0.10,0.20,0.30,0.40,0.50,0.60,0.70,0.75,0.80,0.85,0.90,0.95,1.00]);
});
test('frontier is ranked by descending probability (most confident first)',()=>{
 // 10 predictions, only the most confident (prob 0.95) is correct.
 const preds=Array.from({length:10},(_,i)=>({probability:0.95-i*0.01,correct:i===0}));
 const pts=frontier(preds);
 // 10% coverage = 1 most-confident pick (prob 0.95, correct).
 assert.equal(pts[0].settled,1);
 assert.equal(pts[0].won,1);
 assert.equal(pts[0].accuracy,1);
});
test('frontier accuracy degrades as coverage rises on the degraded set',()=>{
 const pts=frontier(degraded);
 const at10=pts.find(p=>p.coverageTarget===0.10);
 const at90=pts.find(p=>p.coverageTarget===0.90);
 const at100=pts.find(p=>p.coverageTarget===1.00);
 assert.equal(at10.accuracy,1);            // top 10% all correct
 assert.ok(at90.accuracy<at10.accuracy);   // degradation
 assert.ok(at100.accuracy<=at90.accuracy); // monotone non-increasing tail
 // Wilson 95% CI is a [lower, upper] pair with lower <= accuracy <= upper.
 assert.ok(Array.isArray(at90.confidence95)&&at90.confidence95.length===2);
 assert.ok(at90.confidence95[0]<=at90.accuracy&&at90.accuracy<=at90.confidence95[1]);
});
test('frontierSummary reports the joint 85/90/99 target is NOT reached on the degraded set',()=>{
 const s=frontierSummary(frontier(degraded));
 assert.equal(s.joint85x90x99Reached,false);
 assert.ok(s.bestWinRateAt90Coverage<0.85);
 assert.equal(s.at90.settled,900); // >=500 settled, but accuracy fails
 assert.match(s.note,/NOT reached/);
});
test('frontierSummary reports the joint target IS reached when top 90% are correct',()=>{
 const s=frontierSummary(frontier(reach));
 assert.equal(s.joint85x90x99Reached,true);
 assert.ok(s.bestWinRateAt90Coverage>=0.85);
 assert.match(s.note,/reached/);
});
test('frontierSummary identifies the largest accuracy drop between levels',()=>{
 const s=frontierSummary(frontier(degraded));
 assert.ok(s.worstAccuracyDrop&&Number.isFinite(s.worstAccuracyDrop.drop));
 assert.ok(s.worstAccuracyDrop.from<s.worstAccuracyDrop.to);
});
test('frontier handles empty input without throwing',()=>{
 const pts=frontier([]);
 assert.equal(pts.length,FRONTIER_COVERAGE_LEVELS.length);
 assert.equal(pts.every(p=>p.accuracy===null&&p.settled===0),true);
});
