export const manifest={id:'/',name:'Touchline Football',short_name:'Touchline',start_url:'/#overview',scope:'/',display:'standalone',background_color:'#142b25',theme_color:'#142b25',icons:[{src:'/app-icon.svg',sizes:'any',type:'image/svg+xml',purpose:'any'}]};
export const icon='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="80" fill="#142b25"/><g fill="none" stroke="#b8ed55" stroke-width="20"><rect x="88" y="88" width="336" height="336" rx="20"/><path d="M256 88v336M88 184h80v144H88m336-144h-80v144h80"/><circle cx="256" cy="256" r="66"/></g></svg>';
export const worker=`
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.mode==='navigate'&&u.origin===self.location.origin&&u.pathname==='/')e.respondWith(fetch(e.request).catch(()=>new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>Touchline offline</title><h1>Touchline is offline</h1><p>Reconnect to see current fixtures and scores.</p><a href="/">Retry</a>',{headers:{'Content-Type':'text/html; charset=utf-8'}})))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{const c=cs.find(c=>new URL(c.url).pathname==='/');return c?c.focus():self.clients.openWindow('/#fixtures')}))});
`;
