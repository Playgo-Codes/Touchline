import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCoreLeagueListing,parseLeagueDetail,parseScoreboardProbe,classifyCompetition,runDiscoveryStep,readCompetitionRegistry,writeCompetitionRegistry,seedRegistry,registryCollectableLeagues,discoveryReadModel,seedCatalog,discoveryPolicy,confederationOf} from '../src/competition-discovery.mjs';
import {createRegistryEntry,applyEvidence,applyRegistryTransition} from '../src/competition-registry.mjs';

const now=Date.UTC(2026,11,3,12,0,0);
const storageOf=()=>{const store=new Map();return {get:async key=>store.has(key)?structuredClone(store.get(key)):null,put:async(key,value)=>{store.set(key,structuredClone(value))},_store:store};};
const kvOf=()=>{const store=new Map();return {get:async(key,type)=>{const v=store.has(key)?store.get(key):null;return type==='json'&&typeof v==='string'?JSON.parse(v):structuredClone(v)},put:async(key,value)=>store.set(key,value),_store:store}};

test('the core league catalogue parses into unique slugs',()=>{
 const listing=parseCoreLeagueListing({count:3,pageCount:1,items:[
  {$ref:'http://sports.core.api.espn.com/v2/sports/soccer/leagues/eng.1?lang=en'},
  {$ref:'http://sports.core.api.espn.com/v2/sports/soccer/leagues/uefa.champions?lang=en'},
  {$ref:'http://sports.core.api.espn.com/v2/sports/soccer/leagues/eng.1?lang=en'},
  {$ref:'not-a-ref'}
 ]});
 assert.deepEqual(listing.slugs,['eng.1','uefa.champions']);
 assert.equal(listing.pageCount,1);
 assert.deepEqual(parseCoreLeagueListing(null).slugs,[]);
});

test('league details yield official identity and season window',()=>{
 const detail=parseLeagueDetail({displayName:'English Premier League',name:'English Premier League',country:{name:'England',slug:'england'},season:{year:2026,startDate:'2026-06-01T04:00Z',endDate:'2027-06-01T03:59Z'},isTournament:false},'eng.1');
 assert.equal(detail.name,'English Premier League');
 assert.equal(detail.country,'England');
 assert.equal(detail.countryCode,'ENG');
 assert.equal(detail.currentSeason.year,2026);
 assert.equal(parseLeagueDetail({displayName:'  '},'x'),null);
 assert.equal(parseLeagueDetail(null,'x'),null);
});

test('scoreboard probes separate verified data from missing coverage',()=>{
 const ok=parseScoreboardProbe({leagues:[{name:'Kenyan Premier League'}],events:[
  {competitions:[{status:{type:{state:'pre'}},competitors:[{team:{id:'1'}},{team:{id:'2'}}]}]},
  {competitions:[{status:{type:{state:'post'}},competitors:[{team:{id:'2'}},{team:{id:'3'}}]}]}
 ]});
 assert.equal(ok.available,true);
 assert.equal(ok.events,2);
 assert.equal(ok.teams,3);
 assert.equal(ok.upcoming,1);
 const empty=parseScoreboardProbe({leagues:[{name:'Gambrinus Liga'}],events:[]});
 assert.deepEqual(empty,{available:true,reason:null,leagueName:'Gambrinus Liga',events:0,teams:0,upcoming:0,finished:0});
 const missing=parseScoreboardProbe({error:{code:400,message:'failed to get events'}});
 assert.equal(missing.available,false);
 assert.equal(missing.reason,'provider-unavailable');
 assert.equal(parseScoreboardProbe(null).reason,'provider-unavailable');
});

test('classification separates gender, age, type and division',()=>{
 assert.equal(classifyCompetition('eng.w.1','Women\'s Super League').gender,'women');
 assert.equal(classifyCompetition('usa.nwsl','National Women\'s Soccer League').gender,'women');
 assert.equal(classifyCompetition('uefa.euro_u21','UEFA European Under-21 Championship').age,'u21');
 assert.equal(classifyCompetition('fifa.olympics','Olympic Football').age,'u23');
 assert.equal(classifyCompetition('eng.1','Premier League').type,'league');
 assert.equal(classifyCompetition('fifa.worldq.caf','CAF World Cup qualifying').type,'qualifier');
 assert.equal(classifyCompetition('conmebol.libertadores','CONMEBOL Libertadores').type,'continental');
 assert.equal(classifyCompetition('eng.fa','FA Cup').type,'cup');
 assert.equal(classifyCompetition('eng.2','EFL Championship').division,2);
 assert.equal(confederationOf('Tanzania'),'CAF');
 assert.equal(confederationOf('Brazil'),'CONMEBOL');
 assert.equal(confederationOf('Atlantis'),'GLOBAL');
});

test('the seed catalogue covers every confederation including East Africa',()=>{
 const confederations=new Set(seedCatalog.map(([, , , , , ,])=>null).flatMap(()=>[]));
 const byConf={};
 for(const [,name,country] of seedCatalog){
  const conf=confederationOf(country);
  byConf[conf]=(byConf[conf]||0)+1;
  assert.ok(typeof name==='string'&&name.length>2);
 }
 for(const conf of ['UEFA','CAF','AFC','CONMEBOL','CONCACAF','OFC'])assert.ok(byConf[conf]>=4,conf+' needs candidates');
 const slugs=new Set(seedCatalog.map(([slug])=>slug));
 for(const slug of ['tan.1','ken.1','uga.1','rwa.1','rsa.1','nga.1','zam.1','zim.1'])assert.ok(slugs.has(slug),slug+' must be seeded');
 assert.ok(new Set(seedCatalog.map(([,n])=>n)).size===seedCatalog.length,'seed names must be unique');
 assert.ok(slugs.size===seedCatalog.length,'seed slugs must be unique');
 assert.ok(seedCatalog.some(([,n])=>n.startsWith('Tanzanian')),'Tanzania is a priority candidate');
});

test('seeding is idempotent and shards respect the DO value cap',async()=>{
 const storage=storageOf();
 const first=await seedRegistry(storage,now);
 assert.ok(first.seeded>=120);
 const second=await seedRegistry(storage,now+60000);
 assert.equal(second.seeded,0);
 assert.equal(second.count,first.count);
 const index=storage._store.get('competition-registry:v1:index');
 assert.equal(index.count,first.count);
 assert.equal(index.shards,Math.ceil(first.count/100));
 for(let i=0;i<index.shards;i++){
  const shard=storage._store.get('competition-registry:v1:shard:'+i);
  assert.ok(JSON.stringify(shard).length<128*1024,'shard must stay under the DO value limit');
 }
 const entries=await readCompetitionRegistry(storage);
 assert.equal(entries.length,first.count);
});

test('a discovery step verifies one candidate and advances the registry',async()=>{
 const storage=storageOf();
 await seedRegistry(storage,now);
 const kenyaIndex=seedCatalog.findIndex(([slug])=>slug==='ken.1');
 await storage.put('discovery-cursor',{phase:'catalog',position:kenyaIndex,catalogPage:1,catalogRefreshedAt:new Date(now).toISOString()});
 const env={LIVE_CACHE:kvOf()};
 const detail=Response.json({displayName:'Kenyan Premier League',name:'Kenyan Premier League',country:{name:'Kenya',slug:'kenya'},season:{year:2026,startDate:'2026-08-01',endDate:'2027-06-01'}});
 const probe=Response.json({leagues:[{name:'Kenyan Premier League'}],events:[{competitions:[{status:{type:{state:'pre'}},competitors:[{team:{id:'11'}},{team:{id:'12'}}]}]}]});
 let calls=[];
 const receipt=await runDiscoveryStep({env,storage,now:now+600000,fetcher:async url=>{
  calls.push(url);
  if(url.includes('sports.core.api.espn.com/v2/sports/soccer/leagues/ken.1'))return detail;
  if(url.includes('/scoreboard'))return probe;
  return Response.json({count:0,pageCount:1,items:[]});
 }});
 assert.equal(receipt.state,'completed');
 assert.ok(receipt.processed>=1);
 assert.ok(calls.length<=discoveryPolicy.maxRequestsPerStep+1,'provider budget must stay bounded');
 const entries=await readCompetitionRegistry(storage);
 const kenya=entries.find(entry=>entry.providerSlug==='ken.1');
 assert.equal(kenya.state,'researching');
 assert.equal(kenya.name,'Kenyan Premier League');
 assert.equal(kenya.confederation,'CAF');
 assert.equal(kenya.evidence.fixtureCount,1);
 assert.equal(kenya.evidence.teamCount,2);
 // same slot is throttled
 const again=await runDiscoveryStep({env,storage,now:now+600030,fetcher:async()=>{throw Error('must not fetch')}});
 assert.equal(again.state,'skipped');
});

test('a candidate without provider data is reported honestly, not dropped',async()=>{
 const storage=storageOf();
 await seedRegistry(storage,now);
 await storage.put('discovery-cursor',{phase:'research',position:0,catalogPage:1,catalogRefreshedAt:new Date(now).toISOString()});
 const env={LIVE_CACHE:kvOf()};
 // pick the first discovered candidate by forcing the cursor position
 await runDiscoveryStep({env,storage,now:now+600000,fetcher:async url=>{
  if(url.includes('/scoreboard'))return Response.json({error:{code:404,message:'not found'}},{status:404});
  return Response.json({displayName:'Whatever',country:{name:'X'},season:{year:2026}},{status:200});
 }});
 const entries=await readCompetitionRegistry(storage);
 const failed=entries.filter(entry=>entry.state==='provider-unavailable'||entry.state==='insufficient-evidence');
 assert.equal(failed.length,1);
 assert.ok(failed[0].probeRecheckAt,'a recheck must be scheduled');
 assert.ok(/coverage|fixture|failed/i.test(failed[0].note||''),"note was "+failed[0].note);
});

test('evidence sync promotes collecting competitions without any requests',async()=>{
 const storage=storageOf();
 await seedRegistry(storage,now);
 await storage.put('discovery-cursor',{phase:'evidence',position:0,catalogPage:1,catalogRefreshedAt:new Date(now).toISOString()});
 let entry=createRegistryEntry({name:'Nigerian Professional League',country:'Nigeria',confederation:'CAF',type:'league',provider:'espn',providerSlug:'nga.1'},now);
 entry=applyEvidence(entry,{fixtureCount:1,teamCount:20},now);
 entry=applyRegistryTransition(entry,'researching','',now);
 await writeCompetitionRegistry(storage,[...(await readCompetitionRegistry(storage)).filter(e=>e.id!==entry.id),entry]);
 const env={LIVE_CACHE:kvOf()};
 env.LIVE_CACHE._store.set('expanded-history-status:Nigerian Professional League',JSON.stringify({matches:36,backfillDatesRemaining:400,checkedAt:new Date(now).toISOString()}));
 const receipt=await runDiscoveryStep({env,storage,now:now+600000,fetcher:async()=>{throw Error('no provider requests allowed in evidence phase')}});
 assert.equal(receipt.state,'completed');
 const entries=await readCompetitionRegistry(storage);
 const nga=entries.find(e=>e.providerSlug==='nga.1');
 assert.equal(nga.state,'collecting');
 assert.equal(nga.evidence.historicalMatchCount,36);
 assert.equal(receipt.requests,0);
});

test('collectable leagues are capped and exclude unverified competitions',async()=>{
 const entries=[];
 for(let i=0;i<50;i++){
  let entry=createRegistryEntry({name:'League '+i,country:'X'+i,confederation:'UEFA',type:'league',provider:'espn',providerSlug:'x.'+i},now);
  entry=applyEvidence(entry,{fixtureCount:1,teamCount:20},now);
  entry=applyRegistryTransition(entry,'researching','',now);
  entry=applyEvidence(entry,{historicalMatchCount:100-i},now);
  entry=applyRegistryTransition(entry,'collecting','',now);
  entries.push(entry);
 }
 const uncovered=createRegistryEntry({name:'Tanzanian Premier League',country:'Tanzania',confederation:'CAF',type:'league',provider:'espn',providerSlug:'tan.1'},now);
 const collectable=registryCollectableLeagues([...entries,uncovered]);
 assert.equal(collectable.length,discoveryPolicy.collectableCap);
 assert.ok(collectable.every(([name,slug])=>typeof name==='string'&&typeof slug==='string'));
 assert.ok(!collectable.some(([name])=>name==='Tanzanian Premier League'),'unprobed competitions must not collect');
 assert.equal(collectable[0][0],'League 0','most evidence first');
});

test('the read model powers the discovery dashboard',async()=>{
 const storage=storageOf();
 await seedRegistry(storage,now);
 const entries=await readCompetitionRegistry(storage);
 let kenya=entries.find(e=>e.providerSlug==='ken.1');
 kenya=applyEvidence(kenya,{fixtureCount:2,teamCount:16},now);
 kenya=applyRegistryTransition(kenya,'researching','',now);
 await writeCompetitionRegistry(storage,entries.map(e=>e.id===kenya.id?kenya:e));
 const model=discoveryReadModel(await readCompetitionRegistry(storage),{confederation:'CAF',limit:5});
 assert.ok(model.entries.length>=5);
 assert.ok(model.competitions>=5);
 assert.ok(model.total>=5);
 assert.equal(model.byConfederation.CAF>=5,true);
 assert.ok(model.generatedAt);
 assert.ok(model.entries.every(e=>e.confederation==='CAF'));
});

test('the audited countries are registry candidates with verified slugs',()=>{
 const slugs=new Set(seedCatalog.map(([slug])=>slug));
 // 2026-12-05 provider audit: these endpoints answer on the ESPN scoreboard.
 for(const live of ['chn.1','ind.1','ind.2','idn.1','tha.1','isr.1','ken.1','uga.1','kor.1'])
  assert.ok(slugs.has(live),live+' must be a registry candidate');
 // ESPN carries no endpoint for these competitions (probed 2026-12-05), but
 // they stay in the catalogue so the registry shows them honestly as
 // provider-unavailable instead of silently dropping the countries.
 for(const noData of ['vnm.1','uzb.1','tpe.1','khm.1','lao.1','prk.1','tan.1'])
  assert.ok(slugs.has(noData),noData+' must stay visible as a no-data candidate');
 // Scottish cups: sco.cis is the League Cup, sco.tennents the Scottish Cup.
 const cis=seedCatalog.find(([slug])=>slug==='sco.cis');
 const tennents=seedCatalog.find(([slug])=>slug==='sco.tennents');
 assert.equal(cis[1],'Scottish League Cup');
 assert.equal(tennents[1],'Scottish Cup');
});
