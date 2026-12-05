import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../src/dashboard.js',import.meta.url),'utf8');
const code=source.slice(source.indexOf('function valid(next){'),source.indexOf('function teamIdentity('));
const fixture={home:'A',away:'B',kickoff:'2026-12-06T12:00:00Z',probs:[.6,.2,.2]};
function setup(matches=[fixture]){
 const context=vm.createContext({data:{matches},validWinProbabilities:p=>Array.isArray(p)&&p.length===3&&p.every(Number.isFinite)});
 vm.runInContext(code,context);
 return context;
}
test('valid schedule without optional evaluation is accepted',()=>{
 const c=setup();assert.equal(c.valid({matches:[fixture]}),true);
});
test('malformed and partially malformed snapshots cannot replace cached fixtures',()=>{
 const c=setup();
 for(const matches of [[null],[fixture,null],[{...fixture,home:' '}],[{...fixture,kickoff:'invalid'}]]){
  assert.equal(c.valid({matches}),false);assert.equal(c.data.matches[0],fixture);
 }
});
test('empty unavailable feed rejected while healthy empty feed accepted',()=>{
 const c=setup();
 for(const feed of [undefined,{online:false},{online:true,state:'stale'},{online:true,state:'waiting'}])assert.equal(c.valid({matches:[],feed}),false);
 assert.equal(c.valid({matches:[],feed:{online:true,state:'online'}}),true);
});
test('missing probabilities retain fixture but fail verification',()=>{
 const c=setup();const next={matches:[{...fixture,probs:null,verification:{passed:true}}]};
 assert.equal(c.valid(next),true);assert.equal(next.matches[0].analysisPending,true);assert.equal(next.matches[0].verification.passed,false);
});
test('valid recovery snapshot accepted after invalid response',()=>{
 const c=setup();assert.equal(c.valid({matches:[null]}),false);
 assert.equal(c.valid({matches:[fixture],feed:{online:true}}),true);
});
