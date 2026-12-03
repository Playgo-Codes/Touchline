export const manifest={id:'/',name:'Touchline Football',short_name:'Touchline',start_url:'/#overview',scope:'/',display:'standalone',background_color:'#142b25',theme_color:'#142b25',icons:[{src:'/app-icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/app-icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/app-icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'}]};
export const icon='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="80" fill="#142b25"/><g fill="none" stroke="#b8ed55" stroke-width="20"><rect x="88" y="88" width="336" height="336" rx="20"/><path d="M256 88v336M88 184h80v144H88m336-144h-80v144h80"/><circle cx="256" cy="256" r="66"/></g></svg>';
export const worker=`
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.mode==='navigate'&&u.origin===self.location.origin&&u.pathname==='/')e.respondWith(fetch(e.request).catch(()=>new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>Touchline offline</title><h1>Touchline is offline</h1><p>Reconnect to see current fixtures and scores.</p><a href="/">Retry</a>',{headers:{'Content-Type':'text/html; charset=utf-8'}})))});
self.addEventListener('push',e=>{let d;try{d=e.data?.json()}catch{}if(!d||typeof d.title!=='string'||typeof d.body!=='string')return;e.waitUntil(self.registration.showNotification(d.title.slice(0,100),{body:d.body.slice(0,300),tag:typeof d.tag==='string'?d.tag.slice(0,150):'touchline',icon:'/app-icon-192.png'}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{const c=cs.find(c=>new URL(c.url).pathname==='/');return c?c.focus():self.clients.openWindow('/#fixtures')}))});
`;

export async function pngIcon(size){
 if(![180,192,512].includes(size))throw Error('Invalid icon size');
 const raw=new Uint8Array(size*(size*3+1));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){const u=x*512/size,v=y*512/size,inside=u>=78&&u<=434&&v>=78&&v<=434;const line=inside&&(Math.abs(u-88)<10||Math.abs(u-424)<10||Math.abs(v-88)<10||Math.abs(v-424)<10||Math.abs(u-256)<10||Math.abs(Math.hypot(u-256,v-256)-66)<10);const i=y*(size*3+1)+1+x*3;raw.set(line?[184,237,85]:[20,43,37],i);}
 const bytes=async()=>new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 const u32=n=>new Uint8Array([n>>>24,n>>>16,n>>>8,n]);
 const chunk=(name,data)=>{const t=new TextEncoder().encode(name),out=new Uint8Array(data.length+12);out.set(u32(data.length));out.set(t,4);out.set(data,8);let crc=0xffffffff;for(const b of out.subarray(4,8+data.length)){crc^=b;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}out.set(u32(crc^0xffffffff),8+data.length);return out;};
 const header=new Uint8Array(13);header.set(u32(size));header.set(u32(size),4);header.set([8,2,0,0,0],8);
 return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',await bytes()),chunk('IEND',new Uint8Array())],{type:'image/png'});
}
