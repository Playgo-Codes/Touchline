import {searchArticles,trendingArticles} from './news-intelligence.mjs';
const key='news:published:v1';
const TAGS=['general','transfers','report','video','injury'];
const CONFIRMATIONS=['confirmed','reported','rumor'];
function validVideo(v){return !!v&&((v.type==='youtube'&&/^[\w-]{11}$/.test(v.id||''))||(v.type==='file'&&typeof v.url==='string'&&v.url.startsWith('https://')&&v.url.length<=600))}
const pick=({id,category,title,summary,sourceName,sourceUrl,publishedAt,image,video,tag,league,author,keyPoints,feedId,sourceReliability,sourceReliabilityBasis,sourceReliabilityNote,confirmationStatus,relatedTeams,sourceCount,alsoReportedBy,storyGroupId,corroboration,provenance,injuryNews,availabilityStatus,availabilityNote})=>({id,category,title,summary,sourceName,sourceUrl,publishedAt,...(image?{image}:{}),...(video?{video}:{}),...(tag?{tag}:{}),...(league?{league}:{}),...(author?{author}:{}),...(Array.isArray(keyPoints)&&keyPoints.length?{keyPoints}:{}),...(feedId?{feedId}:{}),...(Number.isFinite(sourceReliability)?{sourceReliability}:{}),...(sourceReliabilityBasis?{sourceReliabilityBasis}:{}),...(sourceReliabilityNote?{sourceReliabilityNote}:{}),...(CONFIRMATIONS.includes(confirmationStatus)?{confirmationStatus}:{}),...(Array.isArray(relatedTeams)&&relatedTeams.length?{relatedTeams}:{}),...(Number.isInteger(sourceCount)&&sourceCount>=1?{sourceCount}:{}),...(Array.isArray(alsoReportedBy)&&alsoReportedBy.length?{alsoReportedBy}:{}),...(Number.isInteger(storyGroupId)&&storyGroupId>=0?{storyGroupId}:{}),...(corroboration?{corroboration}:{}),...(Array.isArray(provenance)&&provenance.length?{provenance}:{}),...(injuryNews?{injuryNews:true}:{}),...(availabilityStatus?{availabilityStatus}:{}),...(availabilityNote?{availabilityNote}:{})});
export function validArticle(a){
 if(!a||typeof a.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(a.id)||!['news','rumor'].includes(a.category)||typeof a.title!=='string'||!a.title.trim()||a.title.length>240||typeof a.summary!=='string'||!a.summary.trim()||a.summary.length>2000||!Number.isFinite(Date.parse(a.publishedAt))||Date.parse(a.publishedAt)>Date.now()||typeof a.sourceName!=='string'||!a.sourceName.trim())return false;
 if(a.image!=null&&(typeof a.image!=='string'||!a.image.startsWith('https://')||a.image.length>600))return false;
 if(a.video!=null&&!validVideo(a.video))return false;
 if(a.tag!=null&&!TAGS.includes(a.tag))return false;
 if(a.league!=null&&(typeof a.league!=='string'||a.league.length>40))return false;
 if(a.author!=null&&(typeof a.author!=='string'||a.author.length>80))return false;
 if(a.keyPoints!=null&&(!Array.isArray(a.keyPoints)||a.keyPoints.length>5||a.keyPoints.some(p=>typeof p!=='string'||p.length>240)))return false;
 if(a.feedId!=null&&(typeof a.feedId!=='string'||a.feedId.length>40))return false;
 if(a.sourceReliability!=null&&(typeof a.sourceReliability!=='number'||!(a.sourceReliability>=0)||!(a.sourceReliability<=1)))return false;
 if(a.confirmationStatus!=null&&!CONFIRMATIONS.includes(a.confirmationStatus))return false;
 if(a.relatedTeams!=null&&(!Array.isArray(a.relatedTeams)||a.relatedTeams.length>8||a.relatedTeams.some(t=>!t||typeof t.name!=='string'||t.name.length>80)))return false;
 if(a.sourceCount!=null&&!(Number.isInteger(a.sourceCount)&&a.sourceCount>=1))return false;
 if(a.alsoReportedBy!=null&&(!Array.isArray(a.alsoReportedBy)||a.alsoReportedBy.length>6||a.alsoReportedBy.some(s=>typeof s!=='string'||s.length>120)))return false;
 if(a.storyGroupId!=null&&!(Number.isInteger(a.storyGroupId)&&a.storyGroupId>=0))return false;
 if(a.sourceReliabilityBasis!=null&&(a.sourceReliabilityBasis!=='editorial'))return false;
 if(a.sourceReliabilityNote!=null&&(typeof a.sourceReliabilityNote!=='string'||a.sourceReliabilityNote.length>200))return false;
 if(a.corroboration!=null&&!['single','corroborated','syndicated'].includes(a.corroboration))return false;
 if(a.injuryNews!=null&&a.injuryNews!==true)return false;
 if(a.availabilityStatus!=null&&!['unconfirmed','confirmed'].includes(a.availabilityStatus))return false;
 if(a.availabilityNote!=null&&(typeof a.availabilityNote!=='string'||a.availabilityNote.length>200))return false;
 if(a.provenance!=null&&(!Array.isArray(a.provenance)||a.provenance.length>12||a.provenance.some(p=>!p||typeof p!=='object'||(p.sourceName!=null&&typeof p.sourceName!=='string')||(p.sourceUrl!=null&&typeof p.sourceUrl!=='string')||(p.confirmationStatus!=null&&!CONFIRMATIONS.includes(p.confirmationStatus)))))return false;
 try{return new URL(a.sourceUrl).protocol==='https:'}catch{return false}
}
// Build the {id:{likes,comments}} engagement map used by trending. Falls back
// to an empty map when no snapshot has been written by the cycle, in which
// case trending degrades gracefully to a recency ordering.
async function engagementCounts(env){
 try{const v=await env.LIVE_CACHE.get('news-engagement-counts','json');return v&&typeof v==='object'?v:{};}catch{return {}}
}
export async function readNews(request,env){
 const q=new URL(request.url).searchParams,category=q.get('category')||'news';
 if(!['news','rumor'].includes(category))return Response.json({error:'Invalid category'},{status:400});
 const tag=q.get('tag');
 if(tag!=null&&!TAGS.includes(tag))return Response.json({error:'Invalid tag'},{status:400});
 const confirmation=q.get('confirmation');
 if(confirmation!=null&&!CONFIRMATIONS.includes(confirmation))return Response.json({error:'Invalid confirmation'},{status:400});
 const team=q.get('team'),league=q.get('league'),query=q.get('q')||'',trending=q.get('trending')==='1';
 const page=Math.max(1,Math.abs(parseInt(q.get('page')||'1',10)||1));
 const limit=Math.max(1,Math.min(100,Math.abs(parseInt(q.get('limit')||'30',10)||30)));
 try{
 const raw=await env.LIVE_CACHE.get(key,'json');
 const id=q.get('id');if(id&&!/^[a-zA-Z0-9_-]{1,100}$/.test(id))return Response.json({error:'Invalid article ID'},{status:400});
 const seen=new Set();
 const all=(Array.isArray(raw)?raw:[]).filter(a=>validArticle(a)&&a.category===category&&!a.retracted&&(!id||a.id===id)).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).filter(a=>{if(seen.has(a.id))return false;seen.add(a.id);return true;});
 if(id)return Response.json({category,articles:all.slice(0,1).map(pick)},{headers:{'Cache-Control':'public, max-age=30'}});
 if(trending){
  const counts=await engagementCounts(env);
  const top=trendingArticles(all,counts,Date.now(),limit).map(pick);
  return Response.json({category,articles:top,total:top.length,page:1,limit,trending:true,hasMore:false},{headers:{'Cache-Control':'public, max-age=30'}});
 }
 const res=searchArticles(all,{q:query,tag,league,team,confirmation,page,limit});
 return Response.json({category,articles:res.articles.map(pick),total:res.total,page:res.page,limit:res.limit,hasMore:res.hasMore},{headers:{'Cache-Control':'public, max-age=30'}});
 }catch{return Response.json({error:'News temporarily unavailable'},{status:503});}
}

// Internal single-writer publishing function; never expose as an unauthenticated route.
export async function publishNews(env,candidates){
 const raw=await env.LIVE_CACHE.get(key,'json');
 const existing=Array.isArray(raw)?raw.filter(validArticle):[];
 const byId=new Map(existing.map(a=>[a.id,a]));
 const urls=new Set(existing.filter(a=>!a.kind).map(a=>a.sourceUrl));
 let published=0;
 for(const a of Array.isArray(candidates)?candidates:[]){
  if(!validArticle(a)||a.retracted||byId.has(a.id)||(!a.kind&&urls.has(a.sourceUrl)))continue;
  const {kind}=a;
  byId.set(a.id,{...pick(a),...(kind?{kind}:{})});
  urls.add(a.sourceUrl);published++;
 }
 const articles=[...byId.values()].sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 const retained=['news','rumor'].flatMap(category=>articles.filter(a=>a.category===category).slice(0,300));
 if(published)await env.LIVE_CACHE.put(key,JSON.stringify(retained));
 return {published,retained:retained.length};
}
