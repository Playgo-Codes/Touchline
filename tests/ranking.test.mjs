import test from 'node:test';
import assert from 'node:assert/strict';
import {rankPredictions} from '../src/ranking.mjs';
const now=Date.UTC(2026,10,30);
const match=(home,p)=>({home,away:'B',league:'Test',kickoff:new Date(now+86400000).toISOString(),status:'upcoming',model:'venue-poisson-v1',verification:{passed:true},probs:[p,.2,.8-p],games:[5,6],recommendation:{team:home}});
test('qualified winners precede weaker candidates',()=>{const r=rankPredictions([match('A',.45),match('C',.65)],now);assert.equal(r[0].home,'C');assert.equal(r[0].qualified,true);assert.equal(r[1].qualified,false)});
test('ranking rejects stale unsupported and expired matches',()=>{const m=match('A',.6);assert.equal(rankPredictions([{...m,stale:true},{...m,model:'old'},{...m,kickoff:new Date(now).toISOString()}],now).length,0)});
test('ranking deduplicates and limits to fifteen',()=>{const rows=Array.from({length:20},(_,i)=>match('A'+i,.6));assert.equal(rankPredictions([...rows,rows[0]],now).length,15)});

test('unverified forecasts are excluded',()=>assert.equal(rankPredictions([{...match('A',.6),verification:{passed:false}}],now).length,0));
