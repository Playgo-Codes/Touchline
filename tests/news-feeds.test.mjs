import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFeed,collectFeedNews,classify,extractMedia,httpsURL,youtubeId} from '../src/news-feeds.mjs';
import {publishNews,readNews} from '../src/news.mjs';
const now=Date.parse('2026-12-03T12:00:00Z');
const feed={id:'t',name:'Test Sport'};
const rss=`<?xml version="1.0"?><rss xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<item><title><![CDATA[Arsenal 2-1 Chelsea: Match report]]></title><link>https://example.com/a1?x=1&amp;y=2</link><description><![CDATA[<p>Saka scored late &amp; Arsenal won.</p>]]></description><pubDate>Thu, 03 Dec 2026 10:00:00 GMT</pubDate><media:thumbnail url="http://img.example.com/a1.jpg" width="976"/></item>
<item><title>Highlights: Barcelona v Real Madrid</title><link>https://example.com/v1</link><description>Watch the La Liga highlights</description><pubDate>Thu, 03 Dec 2026 09:00:00 GMT</pubDate><media:content url="https://cdn.example.com/clip.mp4" medium="video" type="video/mp4"/></item>
<item><title>Gossip: Club linked with striker</title><link>https://example.com/g1</link><description>x</description><pubDate>Thu, 03 Dec 2026 08:00:00 GMT</pubDate><content:encoded><![CDATA[<img src="https://img.example.com/g.png"><iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>]]></content:encoded></item>
<item><title>Too old</title><link>https://example.com/old</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item>
<item><title>Unsafe link</title><link>javascript:alert(1)</link><pubDate>Thu, 03 Dec 2026 08:00:00 GMT</pubDate></item>
</channel></rss>`;
test('parses RSS items, decodes entities and upgrades image URLs to https',()=>{
 const items=parseFeed(rss,feed,now);
 assert.equal(items.length,3);
 assert.equal(items[0].title,'Arsenal 2-1 Chelsea: Match report');
 assert.equal(items[0].url,'https://example.com/a1?x=1&y=2');
 assert.equal(items[0].summary,'Saka scored late & Arsenal won.');
 assert.equal(items[0].image,'https://img.example.com/a1.jpg');
 assert.equal(items[0].tag,'report');
});
test('detects direct video files and YouTube embeds, leagues and rumours',()=>{
 const [,video,gossip]=parseFeed(rss,feed,now);
 assert.deepEqual(video.video,{type:'file',url:'https://cdn.example.com/clip.mp4'});
 assert.equal(video.tag,'video');assert.equal(video.league,'La Liga');
 assert.deepEqual(gossip.video,{type:'youtube',id:'dQw4w9WgXcQ'});
 assert.equal(gossip.category,'rumor');assert.equal(gossip.image,'https://img.example.com/g.png');
});
test('parses Atom entries',()=>{
 const atom=`<feed><entry><title>Transfer: Club signs winger</title><link rel="alternate" href="https://example.com/t1"/><updated>2026-12-03T07:00:00Z</updated><summary>Done deal</summary></entry></feed>`;
 const [a]=parseFeed(atom,feed,now);
 assert.equal(a.url,'https://example.com/t1');assert.equal(a.tag,'transfers');assert.equal(a.image,null);
});
test('helpers reject non-https and credentials',()=>{
 assert.equal(httpsURL('javascript:alert(1)'),null);assert.equal(httpsURL('https://u:p@x.com/a'),null);
 assert.equal(httpsURL('//x.com/a.jpg'),'https://x.com/a.jpg');
 assert.equal(youtubeId('https://youtu.be/dQw4w9WgXcQ'),'dQw4w9WgXcQ');assert.equal(youtubeId('nothing'),null);
 assert.equal(classify('Plain headline').tag,'general');
 assert.deepEqual(extractMedia('<item></item>','https://x.com'),{image:null,video:null});
});
test('one failing feed degrades but does not block others',async()=>{
 const feeds=[{id:'a',name:'A',url:'https://a.example.com/rss'},{id:'b',name:'B',url:'https://b.example.com/rss'}];
 const fetcher=async url=>url.includes('a.example')?new Response(rss,{status:200}):new Response('no',{status:500});
 const r=await collectFeedNews({},now,feeds,fetcher);
 assert.equal(r.state,'degraded');assert.equal(r.feedStatus.b,'failed');assert.equal(r.articles.length,3);
 assert.ok(r.articles.every(a=>/^[a-f0-9]{64}$/.test(a.id)&&a.sourceName==='A'));
 const all=await collectFeedNews({},now,feeds,async()=>new Response('no',{status:503}));
 assert.equal(all.state,'failed');
});
test('published feed articles keep media and are served with it',async()=>{
 const feeds=[{id:'a',name:'A',url:'https://a.example.com/rss'}];
 const r=await collectFeedNews({},now,feeds,async()=>new Response(rss));
 let stored=[];const env={LIVE_CACHE:{get:async()=>stored,put:async(k,v)=>{stored=JSON.parse(v)}}};
 const realNow=Date.now;Date.now=()=>now+1000;
 try{
  assert.equal((await publishNews(env,r.articles)).published,3);
  const res=await (await readNews(new Request('https://x/news?category=news'),env)).json();
  assert.equal(res.articles[0].image,'https://img.example.com/a1.jpg');
  assert.equal(res.articles[0].tag,'report');
  assert.equal(res.articles[1].video.type,'file');
  assert.equal((await publishNews(env,[{...r.articles[0],id:'z',sourceUrl:'https://example.com/z',image:'http://bad'}])).published,0);
 }finally{Date.now=realNow;}
});
