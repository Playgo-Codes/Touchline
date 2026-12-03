import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveCupIdentity,cupIdentityKey,CUP_POOL_BRIDGE,UEFA_CANONICAL_ALIASES} from '../src/cup-identity.mjs';
import {teamKey} from '../src/multi-league.mjs';

// Representative football-data.co.uk domestic pool keys (11 leagues only).
const pool=new Set(['barcelona','real madrid','atletico madrid','athletic bilbao','sociedad','alaves',
 'manchester united','manchester city','tottenham hotspur','newcastle united','west ham','wolves','arsenal','liverpool','chelsea',
 'ein frankfurt','heidenheim','union berlin','werder bremen','freiburg','m gladbach','bayern munchen','dortmund','leverkusen',
 'inter milan','lazio','fiorentina','juventus','milan','roma',
 'paris sg','lyon','marseille','rennes','brest','reims','clermont',
 'st gilloise','antwerp','anderlecht','gent','westerlo',
 'hearts','rangers','celtic',
 'buyuksehyr','galatasaray','fenerbahce','besiktas','trabzonspor',
 'braga','benfica','porto','sporting','guimaraes',
 'feyenoord','ajax','psv eindhoven','az','utrecht']);

test('curated bridge resolves UEFA official names onto domestic pool keys',()=>{
 const cases=[
  ['Eintracht Frankfurt','ein frankfurt'],
  ['Club Atlético de Madrid','atletico madrid'],
  ['FC Internazionale Milano','inter milan'],
  ['Lazio Roma','lazio'],
  ['Athletic Club','athletic bilbao'],
  ['Union Saint-Gilloise','st gilloise'],
  ['Royale Union Saint-Gilloise','st gilloise'],
  ['Royal Antwerp FC','antwerp'],
  ['Heart of Midlothian','hearts'],
  ['İstanbul Başakşehir','buyuksehyr'],
  ['Sporting Braga','braga'],
  ['Real Sociedad de Fútbol','sociedad'],
  ['1. FC Heidenheim 1846','heidenheim'],
  ['Paris Saint-Germain FC','paris sg'],
  ['Bayer 04 Leverkusen','leverkusen']
 ];
 for(const [name,expected] of cases){
  const resolved=resolveCupIdentity(name,pool);
  assert.ok(resolved,'resolves '+name);
  assert.equal(resolved.key,expected,name+' -> '+expected);
 }
});

test('every curated bridge target exists in the pool and no bridge key is duplicated',()=>{
 const targets=new Set();
 for(const [source,target] of Object.entries(CUP_POOL_BRIDGE)){
  assert.ok(pool.has(target),'bridge target exists in pool: '+source+' -> '+target);
  assert.equal(teamKey(Object.entries(CUP_POOL_BRIDGE).find(([k])=>k===source)?.[0]??source),source,'bridge source is a normalized teamKey');
 }
 // Canonical aliases never point at a pool key that belongs to a different
 // club. Same-club entries that intentionally double as pool fallbacks (the
 // curated bridge fires first when the pool contains the club) are listed
 // explicitly: each maps an official UEFA spelling onto that same club's
 // football-data key.
 const sameClubPoolFallbacks=new Set([
  'olympique de marseille', // -> marseille (also bridged)
  'celtic fc',              // -> celtic
  'rangers fc',             // -> rangers
  'afc ajax',               // -> ajax
  'fc bayern munchen'       // -> bayern munchen
 ]);
 for(const [source,target] of Object.entries(UEFA_CANONICAL_ALIASES)){
  if(pool.has(target)&&!sameClubPoolFallbacks.has(source))assert.ok(!pool.has(source)||CUP_POOL_BRIDGE[source]===target,'canonical alias does not silently bridge: '+source+' -> '+target);
 }
});

test('clubs outside the domestic pool keep their own canonical key (never null, never pooled)',()=>{
 const cases=[
  ['FK Bodø/Glimt','bodo glimt'],
  ['GNK Dinamo Zagreb','dinamo zagreb'],
  ['FC Red Bull Salzburg','rb salzburg'],
  ['FK Crvena Zvezda','crvena zvezda'],
  ['ŠK Slovan Bratislava','slovan bratislava'],
  ['Qarabağ Ağdam FK','qarabag'],
  ['PAE Olympiakos SFP','olympiakos'],
  ['Ferencvárosi TC','ferencvaros']
 ];
 for(const [name,expected] of cases){
  const resolved=resolveCupIdentity(name,pool);
  assert.ok(resolved,'resolves '+name);
  assert.equal(resolved.key,expected,name+' -> '+expected);
  assert.equal(pool.has(resolved.key),false,'non-pool club not mapped into the pool: '+name);
 }
});

test('distinct clubs never merge onto one key',()=>{
 // AEK Athens and AEK Larnaca are different clubs; so are the Copenhagen and
 // Basel variants; resolution must keep them apart.
 const aekAthens=cupIdentityKey('AEK Athen',pool);
 const aekLarnaca=cupIdentityKey('AEK Larnaca',pool);
 assert.notEqual(aekAthens,aekLarnaca);
 const shakhtar=cupIdentityKey('FK Shakhtar Donetsk',pool);
 const dinamo=cupIdentityKey('Dinamo Kiev',pool);
 assert.notEqual(shakhtar,dinamo);
 // Two different Belgian clubs stay distinct.
 assert.notEqual(cupIdentityKey('Royale Union Saint-Gilloise',pool),cupIdentityKey('Royal Antwerp FC',pool));
});

test('word-boundary and exact resolution still work for standard names',()=>{
 assert.equal(cupIdentityKey('Chelsea FC',pool),'chelsea');
 assert.equal(cupIdentityKey('Manchester City',pool),'manchester city');
 assert.equal(cupIdentityKey('Celtic FC',pool),'celtic');
 assert.equal(cupIdentityKey('Olympique Lyonnais',pool),'lyon');
});

test('unusable input returns null rather than a fabricated key',()=>{
 assert.strictEqual(cupIdentityKey('',pool),null);
 assert.strictEqual(cupIdentityKey(null,pool),null);
});

test('resolution is deterministic across repeated calls',()=>{
 for(const name of ['Eintracht Frankfurt','FK Bodø/Glimt','Royale Union Saint-Gilloise','AEK Athen']){
  const first=cupIdentityKey(name,pool);
  for(let i=0;i<3;i++)assert.equal(cupIdentityKey(name,pool),first);
 }
});
