import {adminCSS,adminNav} from './admin-theme.mjs';
import {historicalLeagues} from './historical.mjs';
import {backtest} from './backtest.mjs';
import {evaluate} from './performance.mjs';
const season=d=>d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);
const key=(league,year)=>'performance-v4:'+league+':'+year;
export async function syncPerformance(env,now=new Date()){
 const leagues=Object.keys(historicalLeagues),league=leagues[Math.floor(now.getTime()/60000)%leagues.length],year=season(now);
 const history=await env.LIVE_CACHE.get('history:'+league+':'+year,'json');
 if(!history?.matches?.length)return;
 const old=await env.LIVE_CACHE.get(key(league,year),'json');
 const archive=await env.LIVE_CACHE.get('history:'+league+':'+(year-1),'json');
 if(old?.historyDate===history.retrievedAt&&old?.archiveDate===(archive?.retrievedAt||null))return;
 const report=evaluate(backtest([...(archive?.matches||[]),...history.matches]));
 await env.LIVE_CACHE.put(key(league,year),JSON.stringify({league,season:year,historyDate:history.retrievedAt,archiveDate:archive?.retrievedAt||null,generatedAt:now.toISOString(),source:history.source,...report}),{expirationTtl:604800});
 return {state:'completed',processedCount:report.evaluated};
}
export async function performanceHealth(env,now=new Date()){
 const year=season(now);
 const leagues=await Promise.all(Object.keys(historicalLeagues).map(async league=>{
 const r=await env.LIVE_CACHE.get(key(league,year),'json');
 return r?{...r,state:'ready'}:{league,state:'waiting'};
 }));
 return {season:year,method:'Historical walk-forward, not recorded live predictions',leagues};
}
export const performancePage=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Touchline Performance</title><style>body{font:16px system-ui;background:#101820;color:#e8eef4;margin:0;padding:24px}main{max-width:1440px;margin:auto}a{color:#80d9c5}section{background:#192630;border:1px solid #34434e;border-radius:12px;padding:24px;margin:16px 0}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:10px;border-bottom:1px solid #34434e} .scroll{overflow:auto}button{padding:12px 18px;border-radius:8px;background:#80d9c5;color:#101820;border:0;font:inherit;cursor:pointer}h1{font-size:32px}h2{font-size:22px}#reports{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:16px}section{min-width:0;margin:0}details{overflow:auto}small{color:#b5c4cf}${adminCSS}</style>${adminNav}<main><h1>Model performance</h1><p>Historical walk-forward evaluation. Not live prediction results.</p><button id="refresh">Refresh reports</button><p id="status" role="status"></p><p><label>Filter league <input id="leagueFilter" type="search" placeholder="Search league"></label></p><div id="reports"></div></main><script>
const pct=x=>x==null?'—':(x*100).toFixed(1)+'%';
const num=x=>x==null?'—':x.toFixed(3);
function el(tag,value,parent){const e=document.createElement(tag);e.textContent=value;parent.append(e);return e}
async function load(){const status=document.getElementById('status'),root=document.getElementById('reports');status.textContent='Loading…';try{const response=await fetch('/performance-data',{cache:'no-store'});if(!response.ok)throw Error('HTTP '+response.status);const data=await response.json();root.replaceChildren();for(const r of data.leagues){const s=el('section','',root);s.dataset.league=r.league.toLowerCase();s.hidden=!s.dataset.league.includes(document.getElementById('leagueFilter').value.toLowerCase());el('h2',r.league,s);if(r.state!=='ready'){el('p','Awaiting evaluation',s);continue}el('small','Generated '+r.generatedAt+' | Historical source '+r.historyDate,s);el('p',r.evaluated+' evaluated / '+r.total+' historical matches; '+pct(r.coverage)+' coverage; '+r.skipped+' excluded',s);const wrap=el('div','',s);wrap.className='scroll';const table=el('table','',wrap);for(const row of [['Strategy','Sample','Coverage','Accuracy','Baseline accuracy','Brier','Log loss','Calibration error'],...r.strategies.map(x=>[x.name,x.sampleSize??x.count??'—',pct(x.coverage),pct(x.accuracy),pct(x.baselineAccuracy),num(x.brier),num(x.logLoss),pct(x.calibrationError)])]){const tr=el('tr','',table);row.forEach(v=>el('td',v,tr))}el('p','Qualified winners: '+pct(r.qualified.accuracy)+' ('+r.qualified.count+') | Other recommended teams: '+pct(r.below.accuracy)+' ('+r.below.count+')',s);if(r.comparison?.paired){el('h3','Paired model comparison',s);el('p','Sample: '+r.comparison.paired+' | Champion log loss: '+r.comparison.champion.logLoss.toFixed(6)+' | Challenger log loss: '+r.comparison.challenger.logLoss.toFixed(6),s);el('p','Shadow model only; no automatic promotion.',s)}if(r.h2hComparison?.paired){el('h3','Head-to-head shadow comparison',s);el('p','Sample: '+r.h2hComparison.paired+' | Champion log loss: '+num(r.h2hComparison.champion.logLoss)+' | H2H log loss: '+num(r.h2hComparison.challenger.logLoss),s)}el('p','Exact score: '+pct(r.exactScoreAccuracy)+' | BTTS: '+pct(r.bttsAccuracy),s);const details=el('details','',s);el('summary','Calibration bins',details);const ct=el('table','',details);for(const c of r.calibration)for(const b of c.bins.filter(b=>b.count)){const tr=el('tr','',ct);[ ['Home','Draw','Away'][c.outcome],pct(b.lower)+'–'+pct(b.upper),'n='+b.count,'Predicted '+pct(b.predicted),'Observed '+pct(b.observed)].forEach(v=>el('td',v,tr))}for(const rec of r.recommendations)el('p',rec,s)}status.textContent='Reports loaded'}catch(e){status.textContent='Unable to refresh: '+e.message}}
document.getElementById('leagueFilter').oninput=e=>{for(const s of document.querySelectorAll('#reports section'))s.hidden=!s.dataset.league.includes(e.target.value.toLowerCase())};document.getElementById('refresh').addEventListener('click',load);load();setInterval(()=>{if(!document.hidden)load()},60000);
</script></html>`;
