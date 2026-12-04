import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {newsFeedSummary,newsEmptyReason,rankEvidenceGap} from '../src/dashboard-reasons.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const read=name=>readFileSync(join(here,'..','src',name),'utf8');

test('newsFeedSummary labels each feed state honestly',()=>{
 assert.deepEqual(newsFeedSummary(null),{known:false});
 assert.equal(newsFeedSummary({state:'completed',externalState:'not configured',published:0,retained:16}).feedLabel,'not configured');
 assert.equal(newsFeedSummary({state:'completed',externalState:'completed',published:2,retained:20}).feedLabel,'connected');
 assert.equal(newsFeedSummary({state:'degraded',externalState:'failed'}).feedLabel,'unavailable');
 assert.equal(newsFeedSummary({state:'stale',externalState:'completed'}).stale,true);
 assert.equal(newsFeedSummary({state:'waiting',externalState:'waiting'}).feedLabel,'starting');
 const disabled=newsFeedSummary({state:'disabled',externalState:'not configured',published:0,retained:4});
 assert.equal(disabled.disabled,true);
 assert.equal(disabled.feedLabel,'disabled');
});

test('newsEmptyReason explains the exact reason a feed has no articles',()=>{
 assert.equal(newsEmptyReason(null).state,'unknown');
 assert.equal(newsEmptyReason({state:'disabled'}).state,'disabled');
 assert.equal(newsEmptyReason({state:'completed',externalState:'not configured'}).state,'not-configured');
 assert.match(newsEmptyReason({state:'completed',externalState:'not configured'}).detail,/NEWS_FEED_URL/);
 assert.equal(newsEmptyReason({state:'degraded',externalState:'failed'}).state,'unavailable');
 assert.equal(newsEmptyReason({state:'failed',externalState:'completed'}).state,'unavailable');
 assert.equal(newsEmptyReason({state:'stale',externalState:'completed'}).state,'stale');
 assert.equal(newsEmptyReason({state:'waiting',externalState:'waiting'}).state,'waiting');
 const fresh=newsEmptyReason({state:'completed',externalState:'completed'},'rumors');
 assert.equal(fresh.state,'no-recent');
 assert.match(fresh.headline,/rumors/);
});

test('rankEvidenceGap quantifies what is missing instead of one sentence',()=>{
 const empty=rankEvidenceGap({minMatches:10,verifiedMatches:0,teams:[]},{windowLabel:'3 Dec 2025 – 3 Dec 2026',monitorLabel:'insufficient evidence · 12:10 EAT'});
 assert.equal(empty.state,'no-evidence');
 assert.match(empty.headline,/No verified ranking evidence yet/);
 assert.equal(empty.lines.length,5);
 assert.match(empty.lines[0],/Teams with verified records: 0/);
 assert.match(empty.lines[1],/Minimum for a rank: 10 verified matches per team/);
 assert.match(empty.lines[2],/Verified matches in window: 0/);
 assert.match(empty.lines[3],/3 Dec 2025 – 3 Dec 2026/);
 assert.match(empty.lines[4],/Last rank monitor: insufficient evidence/);

 const partial=rankEvidenceGap({minMatches:10,verifiedMatches:54,teams:[{rank:null},{rank:null},{rank:1}]});
 assert.equal(partial.state,'ranked');
 assert.match(partial.lines[0],/3 · 1 ranked/);
 assert.equal(partial.headline,null);

 const unranked=rankEvidenceGap({minMatches:10,verifiedMatches:18,teams:[{rank:null},{rank:null}]});
 assert.equal(unranked.state,'insufficient');
 assert.match(unranked.headline,/Not enough verified matches/);
 assert.equal(unranked.lines.length,4);

 assert.equal(rankEvidenceGap({}).state,'no-evidence');
 assert.match(rankEvidenceGap({}).lines[1],/Minimum for a rank: 10/);
});

test('the dashboard wires the reason builders into the bundle',()=>{
 const build=read('build.mjs');
 assert.ok(build.includes("read('dashboard-reasons.mjs')"),'build.mjs must inline the reason builders');
 const js=read('dashboard.js');
 assert.ok(js.includes('rankEvidenceGap('),'renderRank must use rankEvidenceGap');
 assert.ok(js.includes('newsEmptyReason('),'renderNews must use newsEmptyReason');
 assert.ok(js.includes('newsFeedSummary('),'the news health line must use newsFeedSummary');
 assert.ok(js.includes("fetch('/rank-health'"),"the rank page must read the monitor state");
 assert.ok(js.includes("fetch('/news-health'"),"the news page must read the collection status");
 const reasons=read('dashboard-reasons.mjs');
 assert.ok(!/^export .*[^fn{(\s]/m.test(reasons.replace(/^export (function|const)\b/gm,'')),'only export function/const lines may be stripped by the build');
});

test('daily picks order unique team wins by probability across current and recorded forecasts',async()=>{
 const {topWinPicks}=await import('../src/dashboard-reasons.mjs');
 const now=Date.UTC(2026,11,3),kickoff=new Date(now+3600000).toISOString();
 const matches=[.6,.8,.5,.9,.7,.55].map((p,i)=>({home:'Home '+i,away:'Away',league:'Test',kickoff,status:'upcoming',verification:{passed:true},probs:[1-p-.05,.05,p]}));
 const original={...matches[0],home:'Original',analysisPending:true,recordedWinForecast:{probs:[.94,.04,.02]}};
 const rows=topWinPicks([...matches,matches[3],original,{...original,home:'Expired',kickoff:new Date(now).toISOString()},{...original,home:'Conflict',fixtureCorroboration:{state:'conflict'}}],now);
 assert.deepEqual(rows.map(x=>x.probability),[.94,.9,.8,.7,.6]);assert.equal(rows[0].recorded,true);assert.equal(rows[1].team,'Away');
});

test('fixture cards show the stronger team probability, draw, equal chances and recorded forecasts',async()=>{
 const {fixtureWinLabel}=await import('../src/dashboard-reasons.mjs');
 const m={home:'Home',away:'Away',verification:{passed:true},probs:[.2,.21,.59]};
 assert.equal(fixtureWinLabel(m),'Away · 59% win chance');
 assert.equal(fixtureWinLabel({...m,probs:[.33,.42,.25]}),'Draw 42% · Home · 33% win chance');
 assert.equal(fixtureWinLabel({...m,probs:[.4,.2,.4]}),'Either team · 40% win chance each');
 assert.equal(fixtureWinLabel({...m,analysisPending:true,recordedWinForecast:{probs:[.65,.2,.15]}}),'Recorded · Home · 65% win chance');
 assert.equal(fixtureWinLabel({...m,stale:true}),null);
 assert.equal(fixtureWinLabel({...m,probs:[2,-1,0]}),null);
});

test('daily picks roll over at midnight EAT and retain only original forecasts for played matches',async()=>{
 const {topWinPicks}=await import('../src/dashboard-reasons.mjs');
 const now=Date.parse('2026-12-03T22:00:00Z');
 const m={league:'L',home:'A',away:'B',status:'upcoming',verification:{passed:true},probs:[.6,.25,.15],kickoff:'2026-12-04T20:59:59Z'};
 const final={...m,status:'finished',kickoff:'2026-12-03T21:00:00Z',recordedWinForecast:{probs:[.9,.06,.04]}};
 const matches=Array.from({length:12},(_,i)=>({...m,home:String(i)}));
 const picks=topWinPicks([final,{...final,home:'No record',recordedWinForecast:null},{...final,home:'Yesterday',kickoff:'2026-12-03T20:59:59Z'},{...m,home:'Tomorrow',kickoff:'2026-12-04T21:00:00Z'},...matches],now);
 assert.equal(picks.length,10);assert.equal(picks[0].team,'A');assert.equal(picks[0].probability,.9);
 assert.ok(picks.slice(1).every(p=>matches.includes(p.match)));
});

test('probabilities survive missing optional display fields and baseline reasons stay visible as estimates',async()=>{
 const {validWinProbabilities,fixtureWinLabel}=await import('../src/dashboard-reasons.mjs');
 const m={home:'Monterrey',away:'Guadalajara',probs:[.46,.27,.27],model:'baseline-prior-v1',predictionReason:'Insufficient pooled evidence'};
 assert.ok(validWinProbabilities(m.probs));assert.equal(fixtureWinLabel(m),'Home-advantage baseline · Monterrey · 46% win chance');
 assert.equal(fixtureWinLabel({...m,recordedWinForecast:{probs:[.2,.3,.5]}}),'Recorded · Guadalajara · 50% win chance');
});

test('daily qualification uses the unrounded team win probability including exactly 60 percent',async()=>{
 const {topWinPicks}=await import('../src/dashboard-reasons.mjs');
 const now=Date.UTC(2026,11,4,9),kickoff=new Date(now+3600000).toISOString();
 const games=[.5999,.60,.6001].map((p,i)=>({home:'Home '+i,away:'Away',status:'upcoming',kickoff,probs:[p,.2,.8-p],verification:{passed:true}}));
 assert.deepEqual(topWinPicks(games,now).map(p=>p.probability),[.6001,.60]);
});

test('win-chance ranges match the displayed integer across all six boundaries',async()=>{
 const {winBands,inWinBand}=await import('../src/dashboard-reasons.mjs');
 for(const [low,high] of winBands){
  for(let p=0;p<=100;p++)assert.equal(inWinBand(p/100,String(low)),p>=low&&p<=high);
 }
 assert.equal(inWinBand(.604,'46'),true);
 assert.equal(inWinBand(.606,'61'),true);
 assert.equal(inWinBand(null,'0'),false);
 assert.equal(inWinBand(null,'all'),true);
});
