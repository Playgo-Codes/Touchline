import {readFileSync,readdirSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {build} from 'esbuild';

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const crestDir=new URL('crests/',import.meta.url);
const crests=Object.fromEntries(readdirSync(crestDir).filter(f=>f.endsWith('.png')).map(f=>[
  f.slice(0,-4),'data:image/png;base64,'+readFileSync(new URL(f,crestDir)).toString('base64')
]));

const heroFile=new URL('touchline-hero.webp',import.meta.url);
if(!existsSync(heroFile))throw Error('Missing required src/touchline-hero.webp');
const hero='<img id="siteHero" class="site-hero" src="data:image/webp;base64,'+readFileSync(heroFile).toString('base64')+'" alt="Touchline football match intelligence — PlayGO Sports" width="1440" height="720" style="width:100%;height:auto;border-radius:12px;margin:16px 0 0" fetchpriority="high">';
const page=read('page.html')
  .replace('<!--HERO-->',()=>hero)
  .replace('/*STYLE*/',()=>read('style.css'))
  .replace('/*APP*/',()=>'const crestImages='+JSON.stringify(crests)+';\n'+read('pitch.js')+read('dashboard.js'));

writeFileSync(new URL('generated.mjs',import.meta.url),[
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
// Safety net: refuse to ship a bundle that contains secret-shaped strings.
// The Worker must read secrets only from `env` at runtime; the bundle (which is
// served/inlined into the frontend) must be secret-free.
const bundle=readFileSync('dist/server/index.js','utf8');
const secretPatterns=[
 /ghp_[A-Za-z0-9]{20,}/,            // GitHub PAT
 /sk-[A-Za-z0-9]{20,}/,             // OpenAI-style key
 /AKIA[0-9A-Z]{16}/,                // AWS access key id
 /-----BEGIN [A-Z ]*PRIVATE KEY-----/, // private key block
 /Bearer [A-Za-z0-9._-]{16,}\b/     // a bearer token literal (not the regex source)
];
const hit=secretPatterns.find(re=>re.test(bundle));
if(hit)throw Error('Refusing to build: secret-shaped string detected in bundle ('+hit+')');
console.log('Build secret-shape assert: passed');
