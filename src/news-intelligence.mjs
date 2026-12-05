// News intelligence layer: source reliability, three-tier confirmation status,
// cross-source duplicate detection, entity (team) linking, injury classification,
// search/relevance scoring and trending. Every function here is pure and
// side-effect free so it can be unit-tested without network or storage.
//
// No data is fabricated. Reliability scores are static editorial assessments of
// each configured publisher (official confederation feeds and major wire/legacy
// publishers rate highest; gossip outlets rate lowest). Confirmation status is
// derived from the publisher score plus keyword signals in the article text —
// it never asserts a fact the sources did not report.

// Editorial reliability scores (0..1) keyed by feed id (see NEWS_FEEDS).
// Official confederation/federation feeds and major wire services rate highest;
// transfer-rumour/gossip outlets rate lowest. Drives the reliability badge and
// the confirmation-tier classifier.
export const SOURCE_RELIABILITY=Object.freeze({
 fifa:0.99, uefa:0.97, caf:0.95, afc:0.95, concacaf:0.93, conmebol:0.93, ofc:0.9,
 reuters:0.95, bbc:0.95, guardian:0.9, ap:0.9, sky:0.9, espn:0.85, nyt:0.85,
 sportsmole:0.7, transfermarkt:0.6, caughtoffside:0.35,
});
export const DEFAULT_RELIABILITY=0.5;
export function reliabilityOf(feedId){
 const v=SOURCE_RELIABILITY[feedId];
 return Number.isFinite(v)?v:DEFAULT_RELIABILITY;
}

// Keyword signals. 'confirmed' requires an official-source attribution
// (reliability>=0.9) AND confirmation verbs. 'rumor' is a rumour keyword from a
// low-credibility source. Everything else from a credible source is 'reported'.
const RUMOR_WORDS=/\b(rumou?rs?|gossip|reportedly|linked with|eyeing|monitoring|keen on|target(?:s|ed)?|interested in|poised to|could sign|may move|weighing up)\b/i;
const CONFIRM_WORDS=/\b(officially|confirmed|signs? for|joins?|completes? (?:the )?move|medical|unveiled|announces?|reveals?|deal confirmed|agrees? (?:terms|deal))\b/i;

// Three-tier confirmation status: 'confirmed' | 'reported' | 'rumor'.
export function confirmationStatus({reliability=DEFAULT_RELIABILITY,title='',summary=''}={}){
 const text=String(title||'')+' '+String(summary||'');
 const isRumor=RUMOR_WORDS.test(text);
 const isConfirmed=CONFIRM_WORDS.test(text);
 if(isConfirmed&&reliability>=0.9)return 'confirmed';
 if(isRumor&&reliability<0.8)return 'rumor';
 if(reliability>=0.8)return 'reported';
 return 'rumor';
}

// Normalize a headline into a comparison key for cross-source duplicate
// detection: lowercase, strip diacritics + punctuation, collapse whitespace.
// Two articles from different publishers about the same event collapse together.
export function normalizeTitle(title=''){
 return String(title||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim().slice(0,200);
}

// Two articles are duplicates when their normalized titles match exactly, OR
// one title is a contiguous substring of the other (handles section-prefix
// rewrites like "Transfer: <headline>") with a length guard so short or
// templated headlines that differ by one entity ("Arsenal beat Chelsea" vs
// "Arsenal beat Liverpool") do not collapse. Same-publisher matches never fold.
export function areDuplicates(a,b){
 if(!a||!b)return false;
 const sa=a.sourceName||a.sourceUrl, sb=b.sourceName||b.sourceUrl;
 if(sa&&sb&&sa===sb)return false;
 const na=normalizeTitle(a.title), nb=normalizeTitle(b.title);
 if(!na||!nb||na.length<12||nb.length<12)return false;
 if(na===nb)return true;
 const minLen=Math.min(na.length,nb.length);
 return minLen>=20&&(na.includes(nb)||nb.includes(na));
}

// Group articles into deduplicated story clusters. Each cluster keeps the
// earliest article (by publishedAt) as the canonical story and records how many
// distinct sources reported it. Returns canonical articles with sourceCount and
// alsoReportedBy populated. Order follows first appearance.
export function dedupeArticles(articles){
 const groups=[];
 for(const a of Array.isArray(articles)?articles:[]){
  const g=groups.find(grp=>areDuplicates(grp.canonical,a));
  if(g){
   g.sources.add(a.sourceName||a.sourceUrl||'');
   g.members.push(a);
   if(Date.parse(a.publishedAt)<Date.parse(g.canonical.publishedAt))g.canonical=a;
  }else{
   groups.push({canonical:a,members:[a],sources:new Set([a.sourceName||a.sourceUrl||''])});
  }
 }
 return groups.map((g,idx)=>{
  const sources=[...g.sources].filter(Boolean);
  return {...g.canonical,sourceCount:sources.length,alsoReportedBy:sources.filter(s=>s!==(g.canonical.sourceName||g.canonical.sourceUrl)).slice(0,6),storyGroupId:idx};
 });
}

// Entity linking: match known team display names against the article text.
// Returns relatedTeams as [{name}] for each unique known team mentioned.
// Accent-folded, case-insensitive, word-boundary aware: "Café" matches "cafe".
// Short names (<3 chars) are skipped to avoid false positives like "FC".
export function linkEntities(text='',knownTeams=[]){
 if(!text||!Array.isArray(knownTeams)||!knownTeams.length)return [];
 const haystack=normalizeTitle(text);
 const seen=new Set(), out=[];
 for(const name of knownTeams){
  if(typeof name!=='string'||name.length<3)continue;
  const needle=normalizeTitle(name);
  if(!needle||needle.length<3||seen.has(needle))continue;
  const escaped=needle.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  if(new RegExp('(?:^|[^a-z0-9])'+escaped+'(?:[^a-z0-9]|$)').test(haystack)){
   seen.add(needle); out.push({name});
  }
 }
 return out.slice(0,8);
}

// Injury / suspension / availability classification. True when the text
// describes an injury, knock, suspension or return-from-injury story. Used to
// tag the 'injury' category for the dedicated Injury & Availability agent.
const INJURY_WORDS=/\b(injur(?:y|ies|ed)|sidelined|knock|setback|ruled out|hamstring|ACL|cruciate|fitness|doubt|strain|fracture|break|suspended|ban|red[- ]card|miss(?:es|ed)?|returns? from injury|recovery|layout|weeks? out)\b/i;
export function classifyInjury(title='',summary=''){
 return INJURY_WORDS.test(String(title||'')+' '+String(summary||''));
}

// Relevance score (0..1) of a query against an article. Exact title match > title
// substring > summary substring. Used by searchArticles to rank results.
export function relevanceScore(article,q=''){
 const query=normalizeTitle(q);
 if(!query)return 0;
 const title=normalizeTitle(article?.title||'');
 const summary=normalizeTitle(article?.summary||'');
 let score=0;
 if(title===query)score+=1;
 else if(title.includes(query))score+=0.7;
 if(summary.includes(query))score+=0.3;
 return score;
}

// Search + filter + paginate over an in-memory article list.
// Options: q, tag, league, team (matches relatedTeams), confirmation, page, limit.
// Returns {articles, total, page, limit, hasMore}. Sorted by relevance when q
// is present, otherwise by recency.
export function searchArticles(articles,opts={}){
 const {q='',tag=null,league=null,team=null,confirmation=null,page=1,limit=30}={...opts};
 const query=normalizeTitle(q);
 const limitN=Math.max(1,Math.min(100,Math.abs(limit|0)||30));
 const filtered=(Array.isArray(articles)?articles:[]).filter(a=>{
  if(tag&&a.tag!==tag)return false;
  if(league&&a.league!==league)return false;
  if(confirmation&&a.confirmationStatus!==confirmation)return false;
  if(team){const rel=Array.isArray(a.relatedTeams)?a.relatedTeams:[];if(!rel.some(t=>normalizeTitle(t?.name).includes(normalizeTitle(team))))return false;}
  if(query){const s=relevanceScore(a,q);if(s<=0)return false;a._score=s;}
  return true;
 });
 if(query)filtered.sort((a,b)=>(b._score||0)-(a._score||0)||Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 else filtered.sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 const total=filtered.length;
 const pageN=Math.max(1,Math.abs(page|0)||1);
 const start=(pageN-1)*limitN;
 const out=filtered.slice(start,start+limitN).map(({_score,...a})=>a);
 return {articles:out,total,page:pageN,limit:limitN,hasMore:start+limitN<total};
}

// Trending: rank articles by engagement (likes+comments) decayed by age so older
// stories need proportionally more engagement to stay trending.
// countsMap: {articleId:{likes,comments}}. Returns the top N canonical articles.
export function trendingArticles(articles,countsMap={},now=Date.now(),n=8){
 const score=a=>{
  const ageH=(now-Date.parse(a.publishedAt))/3600000;
  if(!Number.isFinite(ageH)||ageH<0)return 0;
  const c=(countsMap&&countsMap[a.id])||{};
  return ((c.likes||0)+(c.comments||0))/Math.sqrt(ageH+1);
 };
 return [...(Array.isArray(articles)?articles:[])]
  .filter(a=>Number.isFinite(Date.parse(a.publishedAt)))
  .sort((a,b)=>score(b)-score(a))
  .slice(0,Math.max(1,n|0));
}

// Stamp a parsed article with reliability, confirmation status and related
// teams. Pure: returns a new enriched article object.
export function enrichArticle(article,{feedId='',knownTeams=[]}={}){
 const reliability=reliabilityOf(feedId);
 const confirmation=confirmationStatus({reliability,title:article?.title,summary:article?.summary});
 const relatedTeams=linkEntities(String(article?.title||'')+' '+String(article?.summary||''),knownTeams);
 return {...article,feedId:article?.feedId||feedId||null,sourceReliability:reliability,confirmationStatus:confirmation,relatedTeams};
}
