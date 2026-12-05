import test from 'node:test';
import assert from 'node:assert/strict';
import {readNews,publishNews} from '../src/news.mjs';
import {classify} from '../src/news-feeds.mjs';

const makeEnv=()=>{const m=new Map();return {LIVE_CACHE:{get:async(k,fmt)=>{const v=m.get(k);return fmt==='json'&&typeof v==='string'?JSON.parse(v):v;},put:async(k,v)=>{m.set(k,v);}},_m:m};};
const NOW=Date.now();
// Build a valid enriched article with the new intelligence fields. Dates are
// relative to real now so validArticle (which rejects future pubDates) accepts them.
const mk=(i,o={})=>{
 const base={id:String(i),category:'news',title:`Story ${i}`,summary:'Summary text',sourceName:['BBC','Sky','ESPN','CaughtOffside'][i%4],sourceUrl:`https://${['bbc','sky','espn','caughtoffside'][i%4]}.co.uk/${i}`,publishedAt:new Date(NOW-i*60000).toISOString(),tag:'general',sourceReliability:0.9,confirmationStatus:'reported',relatedTeams:[]};
 return {...base,...o};
};
const req=(params)=>new Request('https://internal/news?'+new URLSearchParams(params).toString());

test('readNews paginates the latest feed and reports hasMore',async()=>{
 const env=makeEnv();
 await publishNews(env,Array.from({length:40},(_,i)=>mk(i)));
 const r=await readNews(req({}),env);const j=await r.json();
 assert.equal(j.articles.length,30);
 assert.equal(j.total,40);
 assert.equal(j.hasMore,true);
 assert.equal(j.page,1);
 const r2=await readNews(req({page:2,limit:30}),env);const j2=await r2.json();
 assert.equal(j2.articles.length,10);
 assert.equal(j2.page,2);
 assert.equal(j2.hasMore,false);
 // Pages do not overlap.
 assert.equal(j.articles.some(a=>j2.articles.includes(a)),false);
});

test('readNews ranks by relevance when q is present',async()=>{
 const env=makeEnv();
 await publishNews(env,[
  mk(1,{title:'Arsenal win the North London derby',summary:'Arsenal'}),
  mk(2,{title:'Chelsea lose to Arsenal in derby',summary:'arsenal'}),
  mk(3,{title:'Unrelated transfer news',summary:'brief'}),
 ]);
 const r=await readNews(req({q:'arsenal'}),env);const j=await r.json();
 assert.equal(j.total,2);
 // Both match in title and summary (score 1.0); the tie breaks by recency, so
 // the more recent article (id 1) ranks first.
 assert.equal(j.articles[0].title,'Arsenal win the North London derby');
 assert.equal(j.articles[1].title,'Chelsea lose to Arsenal in derby');
});

test('readNews filters by injury tag',async()=>{
 const env=makeEnv();
 await publishNews(env,[
  mk(1,{title:'Striker ruled out with hamstring injury',tag:'injury'}),
  mk(2,{title:'Arsenal beat Chelsea',tag:'general'}),
  mk(3,{title:'Defender suspended after red card',tag:'injury'}),
 ]);
 const r=await readNews(req({tag:'injury'}),env);const j=await r.json();
 assert.equal(j.total,2);
 assert.equal(j.articles.every(a=>a.tag==='injury'),true);
});

test('readNews filters by team via relatedTeams',async()=>{
 const env=makeEnv();
 await publishNews(env,[
  mk(1,{title:'Preview',relatedTeams:[{name:'Arsenal'}]}),
  mk(2,{title:'Preview',relatedTeams:[{name:'Chelsea'}]}),
 ]);
 const r=await readNews(req({team:'arsenal'}),env);const j=await r.json();
 assert.equal(j.total,1);
 assert.equal(j.articles[0].relatedTeams[0].name,'Arsenal');
});

test('readNews filters by confirmation tier',async()=>{
 const env=makeEnv();
 await publishNews(env,[
  mk(1,{title:'Confirmed signing',confirmationStatus:'confirmed'}),
  mk(2,{title:'Gossip',confirmationStatus:'rumor'}),
  mk(3,{title:'Report',confirmationStatus:'reported'}),
 ]);
 const r=await readNews(req({confirmation:'rumor'}),env);const j=await r.json();
 assert.equal(j.total,1);
 assert.equal(j.articles[0].confirmationStatus,'rumor');
});

test('readNews?trending=1 ranks by engagement decayed by age',async()=>{
 const env=makeEnv();
 const articles=[
  mk(1,{title:'old but popular',publishedAt:new Date(NOW-8*3600000).toISOString()}),
  mk(2,{title:'new but quiet',publishedAt:new Date(NOW-30*60000).toISOString()}),
 ];
 await publishNews(env,articles);
 // Engagement snapshot written by the cycle into KV.
 await env.LIVE_CACHE.put('news-engagement-counts',JSON.stringify({'1':{likes:50,comments:10},'2':{likes:0,comments:0}}));
 const r=await readNews(req({trending:'1'}),env);const j=await r.json();
 assert.equal(j.trending,true);
 assert.equal(j.articles[0].title,'old but popular');
});

test('readNews?id= returns a single article',async()=>{
 const env=makeEnv();
 await publishNews(env,[mk(1),mk(2)]);
 const r=await readNews(req({id:'2'}),env);const j=await r.json();
 assert.equal(j.articles.length,1);
 assert.equal(j.articles[0].id,'2');
});

test('classify tags injury headlines with the injury category',()=>{
 assert.equal(classify('Star striker ruled out with hamstring injury').tag,'injury');
 assert.equal(classify('Defender suspended after red card').tag,'injury');
 // Non-injury headlines keep their existing classification.
 assert.equal(classify('Arsenal 2-1 Chelsea: Match report').tag,'report');
 assert.equal(classify('Transfer: Club signs striker').tag,'transfers');
 assert.equal(classify('Plain headline').tag,'general');
});

test('enriched articles preserve reliability and confirmation through publish+read',async()=>{
 const env=makeEnv();
 await publishNews(env,[mk(1,{title:'Real Madrid announce Bellingham deal',sourceName:'BBC',sourceUrl:'https://bbc.co.uk/b',sourceReliability:0.95,confirmationStatus:'confirmed',relatedTeams:[{name:'Real Madrid'}],sourceCount:3,alsoReportedBy:['Sky','ESPN']})]);
 const r=await readNews(req({}),env);const j=await r.json();
 const a=j.articles[0];
 assert.equal(a.sourceReliability,0.95);
 assert.equal(a.confirmationStatus,'confirmed');
 assert.deepEqual(a.relatedTeams,[{name:'Real Madrid'}]);
 assert.equal(a.sourceCount,3);
 assert.deepEqual(a.alsoReportedBy,['Sky','ESPN']);
});
