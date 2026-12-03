// Touchline prediction pipeline diagnostic.
// Runs with: node tests/prediction-diagnostic.mjs
// Prints all findings to stdout and saves to prediction-diagnostic-report.txt
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const here=dirname(fileURLToPath(import.meta.url));
const report=[];
const log=(...args)=>{const line=args.join(' ');report.push(line);console.log(line);};
const section=(title)=>{log('\n'+'='.repeat(70));log(title);log('='.repeat(70));};

section('TOUCHLINE PREDICTION PIPELINE DIAGNOSTIC');
log('Date: '+new Date().toISOString());
log('');

// 1. Check forecast policy — which competitions get forecasts?
section('1. FORECAST POLICY — which competitions get forecasts?');
try{
 const {forecastPolicy,forecastStatus,POOL_COMPETITIONS}=await import('../src/forecast-policy.mjs');
 const {historicalLeagues}=await import('../src/historical.mjs');
 const {feedLeagues}=await import('../src/live.mjs');
 log('Verified competitions (get verified forecasts):');
 forecastPolicy.verifiedCompetitions.forEach(c=>log('  ✓ '+c));
 log('');
 log('Experimental competitions (forecasts recorded but not verified):');
 forecastPolicy.experimentalCompetitions.forEach(c=>log('  ⚠ '+c));
 log('');
 log('Unsupported competitions (NO forecasts at all):');
 const allLeagues=feedLeagues.map(([n])=>n);
 const supported=new Set([...forecastPolicy.verifiedCompetitions,...forecastPolicy.experimentalCompetitions,...Object.keys(historicalLeagues)]);
 const unsupported=allLeagues.filter(l=>!supported.has(l));
 unsupported.forEach(c=>log('  ✗ '+c+'  ['+forecastStatus(c)+']'));
 log('');
 log('Total feed leagues: '+allLeagues.length);
 log('Verified: '+forecastPolicy.verifiedCompetitions.length);
 log('Experimental: '+forecastPolicy.experimentalCompetitions.length);
 log('Unsupported: '+unsupported.length);
 log('');
 log('POOL_COMPETITIONS: '+POOL_COMPETITIONS.join(', '));
 log('historicalLeagues: '+Object.keys(historicalLeagues).join(', '));
}catch(e){log('ERROR loading forecast policy: '+e.message);}

// 2. Check attachForecast requirements
section('2. ATTACH FORECAST — requirements for domestic leagues');
try{
 const {historicalLeagues}=await import('../src/historical.mjs');
 log('Domestic leagues that can get verified forecasts via attachForecast:');
 Object.keys(historicalLeagues).forEach(l=>log('  ✓ '+l+' (football-data.co.uk code: '+historicalLeagues[l]+')'));
 log('');
 log('attachForecast requires:');
 log('  1. match.status === "upcoming"');
 log('  2. match.stale is falsy');
 log('  3. Date.parse(match.kickoff) > now');
 log('  4. match.league is in historicalLeagues OR is "Saudi Pro League"');
 log('  5. history cache exists for the league (history:<league>:<year>)');
 log('  6. history.retrievedAt is within 7 days of now (HISTORY_FRESHNESS_MS, aligned with the KV TTL; the 6-hourly sync keeps it fresh in steady state)');
 log('  7. estimateGoals() returns a valid estimate (needs >= 4 venue samples)');
 log('  8. Team identity must resolve (provider team ID → historical team name)');
 log('');
 log('POTENTIAL BLOCKERS:');
 log('  - History cache may be stale (>7 days old, beyond HISTORY_FRESHNESS_MS / KV TTL) → "Historical cache expired"');
 log('  - History cache may not exist → "Historical cache unavailable"');
 log('  - Team identity may not resolve → "Team identity unresolved"');
 log('  - Insufficient venue samples (<4) → "Insufficient venue history"');
 log('  - Insufficient league history (<40 matches) → "Insufficient league history"');
}catch(e){log('ERROR: '+e.message);}

// 3. Check pool forecast requirements
section('3. POOL FORECAST — requirements for cup/continental competitions');
try{
 const {POOL_COMPETITIONS}=await import('../src/forecast-policy.mjs');
 log('Pool competitions (Saudi, UEFA cups, CAF, AFCON, FA Cup):');
 POOL_COMPETITIONS.forEach(c=>log('  • '+c));
 log('');
 log('poolForecast requires:');
 log('  1. StrengthBook must have enough pooled historical matches');
 log('  2. ensembleForecast() must return a valid forecast');
 log('  3. Both teams must have enough pooled strength data');
 log('');
 log('If poolForecast fails, falls back to:');
 log('  - Saudi: cafProbabilities shadow (analysisPending=true)');
 log('  - CAF: cafProbabilities shadow (analysisPending=true)');
 log('  - UEFA cups: cupShadow (analysisPending=true)');
 log('  - FA Cup: cupShadow (analysisPending=true)');
 log('');
 log('POTENTIAL BLOCKER: If expanded-history:<league> KV cache is empty or');
 log('stale, the StrengthBook has no data and poolForecast returns null.');
}catch(e){log('ERROR: '+e.message);}

// 4. Check ledger snapshot — why predictions might not be recorded
section('4. LEDGER SNAPSHOT — why predictions might not be recorded');
try{
 const {snapshot}=await import('../src/ledger.mjs');
 log('snapshot() requires ALL of these to be true:');
 log('  1. m.verification.passed === true OR m.forecastStatus === "experimental"');
 log('  2. m.stale is falsy');
 log('  3. m.status === "upcoming"');
 log('  4. m.providerId matches /^\\d{1,20}$/');
 log('  5. Date.parse(m.kickoff) > now (future kickoff)');
 log('  6. m.probs is an array of 3 finite numbers in [0,1] summing to 1');
 log('');
 log('TEST: Can a verified forecast pass snapshot?');
 const testMatch={
  league:'Premier League',providerId:'123',home:'Arsenal',away:'Chelsea',
  kickoff:new Date(Date.now()+86400000).toISOString(),status:'upcoming',
  verification:{passed:true},probs:[0.5,0.3,0.2],
  recommendation:{team:'Arsenal'},games:[10,10],model:'ensemble-v2',
  forecastStatus:'verified'
 };
 const snap=snapshot(testMatch,Date.now());
 log('  Result: '+(snap?'PASS — snapshot created':'FAIL — snapshot returned null'));
 if(snap)log('  ID: '+snap.id);
 log('');
 log('TEST: Can an experimental forecast pass snapshot?');
 const testExp={...testMatch,league:'CAF Champions League',verification:{passed:false},forecastStatus:'experimental'};
 const snapExp=snapshot(testExp,Date.now());
 log('  Result: '+(snapExp?'PASS — snapshot created':'FAIL — snapshot returned null'));
 log('');
 log('TEST: Does a forecast WITHOUT verification.passed and WITHOUT forecastStatus pass?');
 const testNoVer={...testMatch,verification:{passed:false},forecastStatus:null};
 const snapNoVer=snapshot(testNoVer,Date.now());
 log('  Result: '+(snapNoVer?'PASS (unexpected)':'FAIL (expected — not recordable)'));
 log('');
 log('ROOT CAUSE ANALYSIS:');
 log('  If forecasts have verification.passed=false AND forecastStatus is null');
 log('  or undefined, they will NOT be recorded. This happens when:');
 log('  - forecastStatus(league) returns "unsupported" (league not in any list)');
 log('  - The match has analysisPending=true (forecast never computed)');
 log('  - The match has predictionReason set (forecast failed)');
}catch(e){log('ERROR: '+e.message);}

// 5. Check enrichForecasts routing
section('5. ENRICH FORECASTS — routing logic');
try{
 log('enrichForecasts(matches, env, now) processes each upcoming match:');
 log('  1. If forecastStatus(league) === "unsupported" → return match as-is (NO forecast)');
 log('  2. If league is in POOL_COMPETITIONS → try poolForecast()');
 log('     - If poolForecast succeeds → return pooled forecast');
 log('     - If poolForecast fails → return shadow (analysisPending=true)');
 log('  3. Otherwise (domestic leagues) → attachForecast()');
 log('     - If history cache unavailable/expired → analysisPending=true');
 log('     - If estimateGoals fails → analysisPending=true');
 log('     - If succeeds → return full forecast with verification');
 log('');
 log('CRITICAL: Leagues NOT in historicalLeagues AND NOT in POOL_COMPETITIONS');
 log('AND NOT in experimentalCompetitions get forecastStatus="unsupported"');
 log('and are returned as-is with NO forecast at all.');
 log('');
 log('These unsupported leagues will show "Analysis pending" on cards because');
 log('they have no model field, no probs, no recommendation — just raw match data.');
}catch(e){log('ERROR: '+e.message);}

// 6. Summary of root causes
section('6. ROOT CAUSE SUMMARY');
log('');
log('Predictions are NOT being placed because:');
log('');
log('A. For NEW domestic leagues added in the coverage expansion (Greek, Swiss,');
log('   Austrian, Polish, Danish, Norwegian, Swedish, Czech, Croatian, Ukrainian,');
log('   Russian, MLS, Liga MX, Argentine, Brasileirao, J1, K League, A-League,');
log('   Egyptian, South African PSL):');
log('   - Only Greek Super League is in historicalLeagues (football-data.co.uk).');
log('   - The rest are NOT in historicalLeagues → forecastStatus="unsupported".');
log('   - They get NO forecast at all — returned as-is with no prediction.');
log('');
log('B. For CUP competitions (Copa del Rey, Coppa Italia, DFB Pokal, etc.):');
log('   - They are NOT in POOL_COMPETITIONS.');
log('   - They are NOT in verifiedCompetitions or experimentalCompetitions.');
log('   - forecastStatus returns "unsupported" → NO forecast.');
log('');
log('C. For UEFA Europa League, Conference League, CAF competitions:');
log('   - They ARE experimental → poolForecast is attempted.');
log('   - If the expanded-history KV cache is empty or stale, poolForecast fails.');
log('   - Falls back to shadow (analysisPending=true, verification.passed=false).');
log('   - Shadow forecasts ARE recorded (forecastStatus="experimental") but show');
log('     as "Analysis pending" in the UI because verification.passed=false.');
log('');
log('D. For domestic leagues WITH history (Premier League, La Liga, etc.):');
log('   - If the football-data.co.uk history cache is >7 days old (beyond HISTORY_FRESHNESS_MS / KV TTL) → "expired".');
log('   - If the team identity cannot resolve → "Team identity unresolved".');
log('   - If there are <4 venue samples → "Insufficient venue history".');
log('   - These all produce analysisPending=true with no verified forecast.');
log('');
log('FIX OPTIONS:');
log('  1. Add new domestic leagues to historicalLeagues (if football-data.co.uk');
log('     has CSV files for them).');
log('  2. Add new cups to POOL_COMPETITIONS and experimentalCompetitions so they');
log('     get pool forecasts (even if experimental).');
log('  3. Ensure the history cache is refreshed regularly (cron job).');
log('  4. For leagues without football-data.co.uk data, add them to');
log('     POOL_COMPETITIONS so they get pooled cross-competition forecasts.');

// Save report
const reportPath=join(here,'..','prediction-diagnostic-report.txt');
writeFileSync(reportPath,report.join('\n'));
log('');
log('='.repeat(70));
log('Report saved to: '+reportPath);
log('='.repeat(70));
