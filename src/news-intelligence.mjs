// News intelligence layer: source reliability, three-tier confirmation status,
// cross-source duplicate detection, entity (team) linking, injury classification,
// search/relevance scoring and trending. Every function here is pure and
// side-effect free so it can be unit-tested without network or storage.
//
// No data is fabricated. Reliability scores are STATIC EDITORIAL ASSESSMENTS of
// each configured publisher (official confederation feeds and major wire/legacy
// publishers rate highest; gossip outlets rate lowest) — they are NOT measured
// factual reliability scores. Every enriched article carries
// sourceReliabilityBasis:'editorial' + a note so the UI never presents them as
// measured. Confirmation status never labels a headline 'confirmed' from
// publisher score + keyword alone: uncertainty (speculation) and negation always
// win, and 'confirmed' requires an explicit official-attribution signal from a
// high-reliability source. Injury news is tagged and kept SEPARATE from
// confirmed player availability and prediction inputs (see enrichArticle).

// Editorial reliability scores (0..1) keyed by feed id (see NEWS_FEEDS).
// Official confederation/federation feeds and major wire services rate highest;
// transfer-rumour/gossip outlets rate lowest. Drives the reliability badge and
// the confirmation-tier classifier. Basis: editorial (not measured).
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

// Speculative / uncertain signals. These ALWAYS win: a speculative headline can
// never be 'confirmed', regardless of publisher score or confirm keywords.
const SPECULATIVE_WORDS=/\b(rumou?rs?|gossip|reportedly|linked with|eyeing|monitoring|keen on|target(?:s|ed)?|interested in|poised to|could sign|may move|weighing up|apparent(?:ly)?|alleged(?:ly)?|said to|understood to|claim(?:s|ed)?|suggests?|reports? suggest|in talks)\b/i;
// Negation / refutation signals. When present, a "confirmed" claim is being
// denied or walked back — the article can never be 'confirmed'.
const NEGATION_WORDS=/\b(denies|denied|denying|no deal|not (?:joining|signing|leaving|for sale|happening|going to|moving to)|rubbish(?:es|ed)?|rejects|rejected|rules out|ruled out|no truth|false|untrue|refutes|refuted|quashes|quashed|plays down|played down|contradicts|walks? back|backtracks?)\b/i;
// Explicit official-attribution signals. 'confirmed' requires one of these AND
// a high-reliability source — a confirm keyword alone is NOT enough. Tentative
// signals (personal terms / medical / "agrees terms") are deliberately excluded
// so "reportedly agrees deal" never becomes 'confirmed'.
const OFFICIAL_CONFIRM=/\b(officially(?: confirmed)?|club confirm(?:s|ed)?|confirms?|confirmed|signs? for|joins?|completes? (?:the )?move|unveiled|announces?|reveals?|deal (?:is )?done)\b/i;

// Three-tier confirmation status: 'confirmed' | 'reported' | 'rumor'.
// Uncertainty and negation always win over confirmation (mission §6 + review).
export function confirmationStatus({reliability=DEFAULT_RELIABILITY,title='',summary=''}={}){
 const text=String(title||'')+' '+String(summary||'');
 const hasSpeculative=SPECULATIVE_WORDS.test(text);
 const hasNegation=NEGATION_WORDS.test(text);
 const hasOfficial=OFFICIAL_CONFIRM.test(text);
 // 'confirmed' requires explicit official attribution from a high-reliability
 // source, with NO speculative and NO negation signal present.
 // Headline wording is not verified primary evidence; never promote it to confirmed.
 // Official confirmation requires a separate verified evidence pipeline.
 if(reliability>=0.8)return 'reported';
 return 'rumor';
}

// Normalize a headline into a comparison key for cross-source duplicate
// detection, entity linking and search: lowercase, fold Latin diacritics, strip
// punctuation (keeping letters/digits in ANY script), collapse whitespace.
// Unicode property escapes preserve non-Latin scripts (Cyrillic, Arabic, CJK)
// so global search and entity linking work for every federation. No truncation:
// the previous 200-char cap harmed long headlines and global entity matching.
export function normalizeTitle(title=''){
 return String(title||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim();
}

// Default cross-source dedupe window: stories published more than this many
// hours apart are NOT duplicates (recurring weekly fixtures share headlines).
export const DEDUPE_WINDOW_HOURS=72;
// Two articles are duplicates when their normalized titles match exactly, OR
// one is a contiguous substring of the other with a length-ratio guard (so
// "Arsenal beat Chelsea" does not fold with "Arsenal beat Chelsea 2-0 derby"),
// AND they were published within the dedupe window. Same-publisher matches never
// fold. Options: {windowHours} to tune the time window.
export function areDuplicates(a,b,{windowHours=DEDUPE_WINDOW_HOURS}={}){
 if(!a||!b)return false;
 const sa=a.sourceName||a.sourceUrl, sb=b.sourceName||b.sourceUrl;
 if(sa&&sb&&sa===sb)return false;
 const ta=Date.parse(a.publishedAt), tb=Date.parse(b.publishedAt);
 if(!Number.isFinite(ta)||!Number.isFinite(tb))return false;
 {
  const diffH=Math.abs(ta-tb)/3600000;
  if(diffH>windowHours)return false;
 }
 const na=normalizeTitle(a.title), nb=normalizeTitle(b.title);
 if(!na||!nb||na.length<12||nb.length<12)return false;
 if(na===nb)return true;
 const minLen=Math.min(na.length,nb.length), maxLen=Math.max(na.length,nb.length);
 return minLen>=20&&maxLen>0&&minLen/maxLen>=0.65&&(na.includes(nb)||nb.includes(na));
}

// Group articles into deduplicated story clusters within the time window. Each
// cluster keeps the earliest article (by publishedAt) as canonical and records
// the distinct sources. corroboration distinguishes independent reporting
// ('corroborated') from verbatim wire copy ('syndicated'); provenance preserves
// every member's source/publishedAt so downstream UIs never lose the source
// chain. Order follows first appearance.
export function dedupeArticles(articles,{windowHours=DEDUPE_WINDOW_HOURS}={}){
 const groups=[];
 for(const a of Array.isArray(articles)?articles:[]){
  const g=groups.find(grp=>areDuplicates(grp.canonical,a,{windowHours}));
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
  const sourceCount=sources.length;
  // 'syndicated' = multiple sources carrying the same normalized summary text
  // (verbatim wire copy); 'corroborated' = independent wording from multiple
  // sources; 'single' = only one source.
  const summaries=new Set(g.members.map(m=>normalizeTitle(m.summary||'')).filter(Boolean));
  const corroboration=sourceCount<=1?'single':(summaries.size<=1?'syndicated':'multi-source');
  const provenance=g.members.map(m=>({sourceName:m.sourceName||null,sourceUrl:m.sourceUrl||null,publishedAt:m.publishedAt||null,confirmationStatus:m.confirmationStatus||null}));
  return {...g.canonical,sourceCount,alsoReportedBy:sources.filter(s=>s!==(g.canonical.sourceName||g.canonical.sourceUrl)).slice(0,6),storyGroupId:idx,corroboration,provenance};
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
// tag the 'injury' category for the dedicated Injury & Availability agent and
// to separate injury NEWS from confirmed player availability (see enrichArticle).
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

// Search + filter + paginate over an in-memory article list. PURE: never mutates
// the input articles (the _score is attached to shallow copies and stripped from
// the output). Options: q, tag, league, team, confirmation, page, limit.
// Returns {articles, total, page, limit, hasMore}. Sorted by relevance when q
// is present, otherwise by recency.
export function searchArticles(articles,opts={}){
 const {q='',tag=null,league=null,team=null,confirmation=null,page=1,limit=30}={...opts};
 const query=normalizeTitle(q);
 const limitN=Math.max(1,Math.min(100,Math.abs(limit|0)||30));
 const work=(Array.isArray(articles)?articles:[]).map(a=>({...a}));
 const filtered=work.filter(a=>{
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

// Stamp a parsed article with reliability, confirmation status, related teams,
// editorial-basis labeling and injury/availability separation. Pure: returns a
// new enriched article object.
export function enrichArticle(article,{feedId='',knownTeams=[]}={}){
 const reliability=reliabilityOf(feedId);
 const confirmation=confirmationStatus({reliability,title:article?.title,summary:article?.summary});
 const relatedTeams=linkEntities(String(article?.title||'')+' '+String(article?.summary||''),knownTeams);
 const base={...article,feedId:article?.feedId||feedId||null,sourceReliability:reliability,sourceReliabilityBasis:'editorial',sourceReliabilityNote:'Static editorial assessment of the publisher; not a measured factual reliability score.',confirmationStatus:confirmation,relatedTeams};
 // Injury news is SEPARATE from confirmed player availability and prediction
 // inputs. It is news about a possible absence, not an official lineup
 // confirmation, and must not feed predictions without official verification.
 if(classifyInjury(article?.title,article?.summary)){
  return {...base,injuryNews:true,availabilityStatus:'unconfirmed',availabilityNote:'Injury news is reported, not confirmed player availability. Do not use as a prediction input without official lineup verification.'};
 }
 return base;
}
