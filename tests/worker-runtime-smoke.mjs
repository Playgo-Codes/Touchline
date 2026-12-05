import assert from 'node:assert/strict';
import {Miniflare} from 'miniflare';
const secret='isolated-runtime-test-secret';
const mf=new Miniflare({modules:true,scriptPath:'dist/server/index.js',compatibilityDate:'2026-11-30',bindings:{ADMIN_REPORT_SECRET:secret},kvNamespaces:['LIVE_CACHE'],durableObjects:{SYNC_COORDINATOR:{className:'SyncCoordinator',useSQLite:true}},durableObjectsPersist:false,kvPersist:false});
try{
 const url='https://touchline.test/prediction-optimization-health';
 assert.equal((await mf.dispatchFetch(url)).status,401);
 const r=await mf.dispatchFetch(url,{headers:{Authorization:'Bearer '+secret}});
 assert.equal(r.status,200,await r.clone().text());
 const data=await r.json();
 assert.equal(data.state,'waiting');
 assert.equal(data.automaticPromotion,false);
 assert.match(data.modelCompatibilityFingerprint,/^[a-f0-9]{64}$/);
 assert.match(data.runtimeSourceFingerprint,/^[a-f0-9]{64}$/);
 console.log('Isolated workerd SQLite Durable Object health probe passed');
}finally{await mf.dispose();}
