import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {build} from 'esbuild';
const scheduler=process.argv.includes('--scheduler');
const secret='isolated-runtime-test-secret';
const dir=await mkdtemp(join(tmpdir(),'touchline-runtime-'));
const sourceDir=join(dir,'source');
const stateDir=await mkdtemp(join(tmpdir(),'touchline-state-'));
const config=join(sourceDir,'wrangler.json');
await mkdir(sourceDir,{recursive:true});
if(scheduler)await build({entryPoints:['tests/fixtures/scheduler-runtime.mjs'],outfile:join(sourceDir,'scheduler.mjs'),bundle:true,format:'esm',platform:'neutral',target:'es2022'});
await writeFile(config,JSON.stringify(scheduler?{name:'touchline-scheduler-test',main:join(sourceDir,'scheduler.mjs'),compatibility_date:'2026-11-30',durable_objects:{bindings:[{name:'TEST',class_name:'SchedulerTest'}]},migrations:[{tag:'v1',new_sqlite_classes:['SchedulerTest']}]}:{name:'touchline-runtime-test',main:resolve('dist/server/index.js'),compatibility_date:'2026-11-30',vars:{ADMIN_REPORT_SECRET:secret},kv_namespaces:[{binding:'LIVE_CACHE',id:'00000000000000000000000000000001'}],durable_objects:{bindings:[{name:'SYNC_COORDINATOR',class_name:'SyncCoordinator'}]},migrations:[{tag:'v1',new_sqlite_classes:['SyncCoordinator']}]}));
const startWorker=()=>spawn(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),'dev','--local','--no-bundle','--config',config,'--ip','127.0.0.1','--port','18765','--persist-to',stateDir],{stdio:['pipe','inherit','inherit'],env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
let child=startWorker();
async function stopWorker(){
 if(child.exitCode!==null||child.signalCode!==null)return;
 const exited=new Promise(r=>child.once('exit',r));
 child.stdin.on('error',()=>{});
 child.stdin.write('x');
 await Promise.race([exited,delay(5000)]);
 if(child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await Promise.race([exited,delay(3000)]);}
 if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exited;}
}

try{
 const base='http://127.0.0.1:18765';
 const url=base+(scheduler?'/health':'/prediction-optimization-health');
 let unauthorized;
 for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error('Wrangler exited '+child.exitCode);try{unauthorized=await fetch(url,{signal:AbortSignal.timeout(1000)});break;}catch{await delay(500);}}
 assert.ok(unauthorized,'Local Worker did not start');
 if(scheduler){
 const read=async path=>{const r=await fetch(base+path,{signal:AbortSignal.timeout(10000)});assert.equal(r.status,200,await r.clone().text());return r.json();};
 const h=await read('/seed');assert.equal(h.execution?.state,'completed',JSON.stringify(h));assert.equal(h.automaticPromotion,false);
 const persisted=await read('/health');assert.deepEqual(persisted.health,h);assert.equal(persisted.result.evidence.settled,1);assert.equal(persisted.result.automaticPromotion,false);
 assert.deepEqual(await read('/repeat'),{state:'not-due'});
 await stopWorker();
 child=startWorker();
 let restored;
 for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error('Restart failed '+child.exitCode);try{const response=await fetch(base+'/health',{signal:AbortSignal.timeout(1000)});if(response.ok){restored=await response.json();break;}}catch{}await delay(500);}
 assert.deepEqual(restored,persisted,'Research state must survive runtime restart');
 assert.deepEqual(await read('/repeat'),{state:'not-due'});
 console.log('Real SQLite scheduler integration and restart persistence passed');
 }else{
 assert.equal(unauthorized.status,401);
 const r=await fetch(url,{headers:{Authorization:'Bearer '+secret},signal:AbortSignal.timeout(10000)});
 assert.equal(r.status,200,await r.clone().text());
 const data=await r.json();
 assert.equal(data.state,'waiting');
 assert.equal(data.automaticPromotion,false);
 assert.match(data.modelCompatibilityFingerprint,/^[a-f0-9]{64}$/);
 assert.match(data.runtimeSourceFingerprint,/^[a-f0-9]{64}$/);
 console.log('Isolated Wrangler SQLite Durable Object health probe passed');
 }
}finally{
 await stopWorker();
 await rm(dir,{recursive:true,force:true});
 await rm(stateDir,{recursive:true,force:true});
}
