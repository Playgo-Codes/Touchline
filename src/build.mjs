import {readFileSync,readdirSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {feedLeagues} from './live.mjs';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
const sourceHash=createHash('sha256');
for(const file of readdirSync(new URL('./',import.meta.url)).filter(f=>f.endsWith('.mjs')||f.endsWith('.json')).filter(f=>f!=='generated.mjs').sort()){sourceHash.update(JSON.stringify([file,readFileSync(new URL(file,import.meta.url),'utf8')]));}
const runtimeSourceFingerprint=sourceHash.digest('hex');
const modelHash=createHash('sha256');
const modelFiles=['predictions.mjs','ensemble-champion.mjs','strength-champion.mjs','challenger.mjs','recommendation-engine.mjs','prospective-candidate.mjs','forecast-policy.mjs','multi-league.mjs','historical.mjs','team-identity.mjs','evidence.mjs','probability.mjs','model-comparison.mjs','ledger.mjs','ensemble.mjs','caf-model.mjs','rest-evidence.mjs','evidence-score.mjs','h2h-model.mjs','cup-model.mjs','cross-league-model.mjs','history-revision.mjs'];
const visited=new Set();
function hashModel(file){
 if(visited.has(file))return;
 visited.add(file);
 const source=readFileSync(new URL(file,import.meta.url),'utf8');
 modelHash.update(JSON.stringify([file,source]));
 for(const match of source.matchAll(/(?:from\s*|import\s*\()\s*['"]\.\/([^'"]+\.mjs)['"]/g)){
  if(match[1]!=='generated.mjs')hashModel(match[1]);
 }
}
for(const file of modelFiles.sort())hashModel(file);
const modelCompatibilityFingerprint=modelHash.digest('hex');

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const crestDir=new URL('crests/',import.meta.url);
const crests=Object.fromEntries(readdirSync(crestDir).filter(f=>f.endsWith('.png')).map(f=>[
  f.slice(0,-4),'data:image/png;base64,'+readFileSync(new URL(f,crestDir)).toString('base64')
]));

const heroFile=new URL('touchline-hero.webp',import.meta.url);
if(!existsSync(heroFile))throw Error('Missing required src/touchline-hero.webp');
const hero='<img id="siteHero" class="site-hero" src="data:image/webp;base64,'+readFileSync(heroFile).toString('base64')+'" alt="Touchline football match intelligence — PlayGO Sports" width="1440" height="720" style="width:100%;height:auto;border-radius:12px;margin:16px 0 0" fetchpriority="high">';
const reasons=read('dashboard-reasons.mjs').replace(/^export (?=(?:async )?(?:function|const)\b)/gm,'');
const page=read('page.html')
  .replace('<!--HERO-->',()=>hero)
  .replace('/*STYLE*/',()=>read('style.css'))
  .replace('/*APP*/',()=>'const rankingLeagues='+JSON.stringify(feedLeagues.map(([name])=>name))+';\nconst crestImages='+JSON.stringify(crests)+';\n'+reasons+'\n'+read('dashboard.js'));

writeFileSync(new URL('generated.mjs',import.meta.url),[
  'export const modelCompatibilityFingerprint='+JSON.stringify(modelCompatibilityFingerprint)+';',
  'export const runtimeSourceFingerprint='+JSON.stringify(runtimeSourceFingerprint)+';',
  'export const page='+JSON.stringify(page)+';',
  'export const verifiedFixtures='+JSON.stringify(JSON.parse(read('fixtures.json')))+';',
  'export const aiModel='+JSON.stringify(JSON.parse(read('ai-model.json')))+';',
].join('\n'));

mkdirSync('dist/server',{recursive:true});
const result=await build({
  entryPoints:['src/service.mjs'],
  outfile:'dist/server/index.js',
  bundle:true,
  format:'esm',
  platform:'neutral',
  target:'es2022',
  minifyWhitespace:false,
  minifyIdentifiers:true,
  minifySyntax:true,
  metafile:true,
  logLevel:'info',
});
const output=Object.values(result.metafile.outputs).find(o=>o.entryPoint?.endsWith('service.mjs'));
if(!output?.exports.includes('SyncCoordinator')||!output.exports.includes('default'))throw Error('Worker build missing required exports');
