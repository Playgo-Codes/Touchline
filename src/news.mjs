const key='news:published:v1';
export function validArticle(a){
 if(!a||typeof a.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(a.id)||!['news','rumor'].includes(a.category)||typeof a.title!=='string'||!a.title.trim()||a.title.length>240||typeof a.summary!=='string'||!a.summary.trim()||a.summary.length>2000||!Number.isFinite(Date.parse(a.publishedAt))||Date.parse(a.publishedAt)>Date.now()||typeof a.sourceName!=='string'||!a.sourceName.trim())return false;
 try{return new URL(a.sourceUrl).protocol==='https:'}catch{return false}
}
export async function readNews(request,env){
 const q=new URL(request.url).searchParams,category=q.get('category')||'news';
 if(!['news','rumor'].includes(category))return Response.json({error:'Invalid category'},{status:400});
 try{
 const raw=await env.LIVE_CACHE.get(key,'json');
 const seen=new Set();
 const articles=(Array.isArray(raw)?raw:[]).filter(a=>validArticle(a)&&a.category===category&&!a.retracted).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).filter(a=>{if(seen.has(a.id))return false;seen.add(a.id);return true;}).slice(0,50).map(({id,category,title,summary,sourceName,sourceUrl,publishedAt})=>({id,category,title,summary,sourceName,sourceUrl,publishedAt}));
 return Response.json({category,articles},{headers:{'Cache-Control':'public, max-age=30'}});
 }catch{return Response.json({error:'News temporarily unavailable'},{status:503});}
}
