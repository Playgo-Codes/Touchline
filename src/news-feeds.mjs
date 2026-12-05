import {enrichArticle,classifyInjury} from './news-intelligence.mjs';
// Free, no-key football news feeds. Each item is normalised to the article
// shape used by news.mjs. Only a short excerpt is kept; readers follow the
// source link for the full story.
//
// Verified 2026-12-05: every URL below returns a live RSS/Atom document
// (HTTP 200 + <rss>/<feed>). Confederation sites (FIFA/UEFA/CAF/AFC/CONCACAF/
// CONMEBOL/OFC) were tested and do NOT expose public RSS (404/403/blocked);
// operators can wire licensed/authorized JSON sources via the NEWS_FEED_URL
// env opt-in (see external-news.mjs) instead of fabricating dead feed URLs.
export const NEWS_FEEDS=[
 {id:'bbc',name:'BBC Sport',url:'https://feeds.bbci.co.uk/sport/football/rss.xml'},
 {id:'bbc-women',name:'BBC Sport Women\'s Football',url:'https://feeds.bbci.co.uk/sport/football/womens/rss.xml'},
 {id:'bbc-ucl',name:'BBC Sport Champions League',url:'https://feeds.bbci.co.uk/sport/football/champions-league/rss.xml'},
 {id:'sky',name:'Sky Sports',url:'https://www.skysports.com/rss/12040'},
 {id:'espn',name:'ESPN',url:'https://www.espn.com/espn/rss/soccer/news'},
 {id:'guardian',name:'The Guardian',url:'https://www.theguardian.com/football/rss'},
 {id:'sportsmole',name:'Sports Mole',url:'https://www.sportsmole.co.uk/football/rss.xml'},
 {id:'nyt',name:'NYT Soccer',url:'https://rss.nytimes.com/services/xml/rss/nyt/Soccer.xml'},
 {id:'caughtoffside',name:'CaughtOffside',url:'https://www.caughtoffside.com/feed/'},
 {id:'transfermarkt',name:'Transfermarkt',url:'https://www.transfermarkt.com/rss/news'},
];
// Priority feeds polled at a faster cadence by the breaking-news agent.
export const BREAKING_FEEDS=['bbc','sky','espn'];
// Gossip/transfer-leaning feeds polled by the rumors agent.
export const RUMOR_FEEDS=['caughtoffside','transfermarkt','guardian','sportsmole'];
const MAX_BYTES=524288,MAX_AGE=259200000,PER_FEED=25;
const LEAGUES=[['Premier League',/premier league|\bEPL\b/i],['La Liga',/la liga|laliga/i],['Serie A',/serie a\b/i],['Bundesliga',/bundesliga/i],['Ligue 1',/ligue 1/i],['Champions League',/champions league/i],['Europa League',/europa league/i],['World Cup',/world cup/i],['AFCON',/afcon|africa cup of nations/i],['Women\'s Football',/women'?s (?:football|soccer)|\bWSL\b|\bNWSL\b|frauen/i],['CAF Champions League',/caf champions league/i],['Nations League',/nations league/i]];

const ENTITIES={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',ndash:'–',mdash:'—',hellip:'…'};
export function decodeEntities(s){
 return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(m,e)=>{
  if(e[0]==='#'){const n=e[1].toLowerCase()==='x'?parseInt(e.slice(2),16):parseInt(e.slice(1),10);return Number.isInteger(n)&&n>0&&n<0x10ffff?String.fromCodePoint(n):'';}
  return Object.hasOwn(ENTITIES,e.toLowerCase())?ENTITIES[e.toLowerCase()]:m;
 });
}
const unwrap=s=>{const m=/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(s);return m?m[1]:decodeEntities(s)};
function tag(block,name){
 const m=new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i').exec(block);
 return m?unwrap(m[1]).trim():'';
}
function attrs(block,name){
 const out=[],re=new RegExp('<'+name+'\\s([^>]*?)/?>','gi');let m;
 while((m=re.exec(block))){const a={};for(const x of m[1].matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g))a[x[1].toLowerCase()]=decodeEntities(x[3]??x[4]);out.push(a);}
 return out;
}
export const stripHTML=s=>decodeEntities(String(s).replace(/<[^>]*>/g,' ')).replace(/\s+/g,' ').trim();
export function httpsURL(value,base){
 try{
  let u=String(value||'').trim();if(!u)return null;
  if(u.startsWith('//'))u='https:'+u;
  const url=new URL(u,base);
  if(url.protocol==='http:')url.protocol='https:';
  if(url.protocol!=='https:'||url.username||url.password)return null;
  return url.href.length<=600?url.href:null;
 }catch{return null}
}
const VIDEO_FILE=/\.(mp4|m3u8|webm)(\?|$)/i;
export function youtubeId(text){
 const m=/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^"'\s<]*&)?v=|embed\/)|youtu\.be\/)([\w-]{11})/i.exec(text);
 return m?m[1]:null;
}
export function extractMedia(block,link){
 const html=tag(block,'content:encoded')+' '+tag(block,'description')+' '+tag(block,'summary')+' '+tag(block,'content');
 const content=attrs(block,'media:content'),thumbs=attrs(block,'media:thumbnail'),enclosures=attrs(block,'enclosure'),links=attrs(block,'link');
 const isVideo=a=>a.medium==='video'||/^video\//i.test(a.type||'')||VIDEO_FILE.test(a.url||'');
 const isImage=a=>a.medium==='image'||/^image\//i.test(a.type||'')||(!a.medium&&!a.type&&/\.(jpe?g|png|webp)(\?|$)/i.test(a.url||''));
 const candidates=[...thumbs,...content.filter(isImage),...enclosures.filter(isImage)].map(a=>a.url);
 const inline=/<img[^>]+src\s*=\s*["']([^"']+)["']/i.exec(html);if(inline)candidates.push(decodeEntities(inline[1]));
 let image=null;for(const c of candidates){image=httpsURL(c,link);if(image)break;}
 let video=null;
 for(const a of [...content,...enclosures,...links.filter(l=>l.rel==='enclosure')]){if(a.url&&isVideo(a)){const u=httpsURL(a.url,link);if(u&&VIDEO_FILE.test(u)){video={type:'file',url:u};break;}}}
 if(!video){const id=youtubeId(html+' '+(link||'')+' '+content.map(a=>a.url||'').join(' '));if(id)video={type:'youtube',id};}
 return {image,video};
}
export function leagueOf(text){for(const [name,re] of LEAGUES)if(re.test(text))return name;return '';}
export function classify(title,{video,link='',summary=''}={}){
 const t=title;
 const rumor=/\b(rumou?rs?|gossip|reportedly|linked with|eyeing|monitoring|keen on|target(?:s|ed)?)\b/i.test(t);
 const transfer=rumor||/\b(transfer|sign(?:s|ed|ing)?|loan|bid|deal|agree[sd]?|fee|release clause|contract|joins?|completes?|swap|offer)\b/i.test(t);
 const report=/\b(match report|player ratings|full[- ]time|as it happened|post-match|reaction)\b/i.test(t)||/\b[A-Z][\w.' -]{2,}\s\d{1,2}\s?[-–]\s?\d{1,2}\s[A-Z]/.test(t);
 const isVideo=Boolean(video)||/\/video\/|\bwatch\b|\bhighlights\b|\bvideo\b/i.test(t+' '+link);
 // Injury / suspension / availability gets its own tag so the News Room can
 // surface an Injury filter and the Injury & Availability agent can monitor it.
 const injury=classifyInjury(t,summary);
 return {rumor,tag:isVideo?'video':transfer?'transfers':report?'report':injury?'injury':'general'};
}
export function parseFeed(xml,feed,now=Date.now()){
 const text=String(xml);
 const blocks=[...text.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi)].map(m=>m[0]).slice(0,PER_FEED);
 const out=[];
 for(const block of blocks){
  const title=stripHTML(tag(block,'title')).slice(0,240);if(!title)continue;
  let link=tag(block,'link');
  if(!link){const l=attrs(block,'link').find(a=>!a.rel||a.rel==='alternate');link=l?.href||'';}
  const sourceUrl=httpsURL(link);if(!sourceUrl)continue;
  const url=new URL(sourceUrl);url.hash='';
  const date=Date.parse(tag(block,'pubDate')||tag(block,'published')||tag(block,'updated')||tag(block,'dc:date'));
  if(!Number.isFinite(date)||date>now+60000||now-date>MAX_AGE)continue;
  const {image,video}=extractMedia(block,url.href);
  const summaryText=stripHTML(tag(block,'description')||tag(block,'summary')||tag(block,'content')||'');
  const summary=(summaryText&&summaryText.toLowerCase()!==title.toLowerCase()?summaryText:title).slice(0,360);
  const author=stripHTML(tag(block,'dc:creator')||tag(block,'author')).slice(0,80);
  const keyPoints=(()=>{const parts=summaryText.split(/(?<=[.!?])\s+/).map(p=>p.trim()).filter(p=>p.length>45&&p.length<240&&p.toLowerCase()!==title.toLowerCase());return [...new Set(parts)].slice(0,3);})();
  const {rumor,tag:kind}=classify(title,{video,link:url.href,summary:summaryText});
  out.push({feedId:feed.id,url:url.href,title,summary,publishedAt:new Date(Math.min(date,now)).toISOString(),image,video,tag:kind,league:leagueOf(title+' '+summaryText),category:rumor?'rumor':'news',sourceName:feed.name,...(author?{author}:{}),...(keyPoints.length?{keyPoints}:{})});
 }
 return out;
}
async function readLimited(response){
 const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0,body='';
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_BYTES)throw Error('Feed too large');body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}
 finally{await reader.cancel().catch(()=>{});}
 return body;
}
async function sha(url){const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url));return Array.from(new Uint8Array(h),x=>x.toString(16).padStart(2,'0')).join('');}
// Fetches every feed independently; one failing feed never blocks the rest.
export async function collectFeedNews(env={},now=Date.now(),feeds=NEWS_FEEDS,fetcher=fetch,knownTeams=[]){
 const results=await Promise.allSettled(feeds.map(async feed=>{
  const response=await fetcher(feed.url,{redirect:'follow',signal:AbortSignal.timeout(6000),headers:{Accept:'application/rss+xml, application/atom+xml, application/xml, text/xml','User-Agent':'Touchline/1.0 (+news aggregator; links to sources)'}});
  if(!response.ok)throw Error('Feed unavailable');
  const finalHost=new URL(response.url||feed.url).protocol;if(finalHost!=='https:')throw Error('Insecure redirect');
  return parseFeed(await readLimited(response),feed,now);
 }));
 const articles=[],feedStatus={};
 for(const [i,r] of results.entries()){
  const feed=feeds[i];
  if(r.status==='fulfilled'){feedStatus[feed.id]=r.value.length;for(const a of r.value){const {url,...rest}=a;articles.push({id:'',sourceUrl:url,...rest});}}
  else feedStatus[feed.id]='failed';
 }
 // Enrich each article with source reliability, three-tier confirmation status
 // and linked team entities, then assign the SHA-256 id from the canonical URL.
 for(let i=0;i<articles.length;i++){const a=articles[i];const e=enrichArticle(a,{feedId:a.feedId,knownTeams});e.id=await sha(a.sourceUrl);articles[i]=e;}
 const failed=Object.values(feedStatus).filter(v=>v==='failed').length;
 return {state:failed===feeds.length?'failed':failed?'degraded':'completed',feedStatus,articles};
}
