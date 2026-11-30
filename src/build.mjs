import {readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const crestDir=new URL('crests/',import.meta.url);
const crests=Object.fromEntries(readdirSync(crestDir).filter(file=>file.endsWith('.png')).map(file=>[
 file.slice(0,-4), 'data:image/png;base64,'+readFileSync(new URL(file,crestDir)).toString('base64')
]));
mkdirSync('dist/server',{recursive:true});
writeFileSync('dist/server/index.js',[
 'const page='+JSON.stringify(read('page.html').replace('/*STYLE*/',()=>read('style.css')).replace('/*APP*/',()=>'const crestImages='+JSON.stringify(crests)+';\n'+read('pitch.js')+read('dashboard.js')))+';',
 'const verifiedFixtures='+JSON.stringify(JSON.parse(read('fixtures.json')))+';',
 'const aiModel='+JSON.stringify(JSON.parse(read('ai-model.json')))+';',
 read('engine.mjs'),read('live.mjs'),read('service.mjs')
].join('\n'));
