// Only operator-approved, licensed feeds may be configured.
export async function collectExternalNews(env,now=Date.now()){
 if(!env.NEWS_FEED_URL)return {state:'not configured',articles:[]};
 const url=new URL(env.NEWS_FEED_URL);
 if(url.protocol!=='https:'||url.username||url.password||!env.NEWS_FEED_HOST||url.hostname!==env.NEWS_FEED_HOST)throw Error('Unapproved feed');
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
 if(!response.ok)throw Error('Feed unavailable');
 const reader=response.body.getReader();let bytes=0;const decoder=new TextDecoder();let body='';
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>262144)throw Error('Feed too large');body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}
 const payload=JSON.parse(body);if(!Array.isArray(payload.articles))throw Error('Invalid feed schema');
 const articles=[];
 for(const a of payload.articles.slice(0,50)){
 if(!a||typeof a.title!=='string'||typeof a.sourceName!=='string'||typeof a.sourceUrl!=='string'||typeof a.publishedAt!=='string')continue;
 const date=Date.parse(a.publishedAt);if(!Number.isFinite(date)||date>now||now-date>172800000)continue;
 let link;try{link=new URL(a.sourceUrl);if(link.protocol!=='https:'||link.username||link.password)continue;link.hash='';}catch{continue;}
 const category=a.category==='rumor'?'rumor':a.category==='news'?'news':null;if(!category)continue;
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(link.href));
 const id=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
 articles.push({id,category,title:a.title.trim().slice(0,240),summary:category==='rumor'?'Unconfirmed report attributed to '+a.sourceName.slice(0,100)+'. Read the original source for details.':'Football news reported by '+a.sourceName.slice(0,100)+'. Read the original source for details.',sourceName:a.sourceName.slice(0,100),sourceUrl:link.href,publishedAt:new Date(date).toISOString()});
 }
 return {state:'completed',articles};
}
