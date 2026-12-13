import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {page as template} from '../src/generated.mjs';
// Controlled UI contract: never depend on the availability of live production forecasts.
const now=Date.now();
const matches=[
 {league:'Premier League',providerId:'1001',home:'Arsenal',away:'Chelsea',homeProviderTeamId:'10',awayProviderTeamId:'20',kickoff:new Date(now+3600000).toISOString(),status:'upcoming',verification:{passed:true},analysisPending:false,probs:[.6,.24,.16],model:'venue-poisson-v1',games:[8,8],recommendation:{team:'Arsenal',winProbability:.6,qualifies:true}},
 {league:'La Liga',providerId:'1003',home:'Barcelona',away:'Valencia',kickoff:new Date(now+7200000).toISOString(),status:'upcoming',verification:{passed:false},analysisPending:true,probs:null,recommendation:null,model:null,predictionReason:'Not recorded — insufficient evidence',evidenceTier:'not-recorded'}
];
const snapshot={matches,feed:{online:true,state:'online'},forecastState:'ready',analysedAt:new Date(now).toISOString(),fixtureDate:new Date(now).toISOString(),statsDate:new Date(now).toISOString()};
const browser=await chromium.launch({headless:true});
try{
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let fail=false,hold=null,requests=0;
  await page.route('https://touchline.test/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/')return route.fulfill({contentType:'text/html',body:template.replace('__SCHEDULE__',()=>JSON.stringify(snapshot).replace(/</g,'\\u003c'))});
   if(path==='/schedule'){requests++;if(hold)await hold;return route.fulfill({status:fail?503:200,contentType:'application/json',body:JSON.stringify(snapshot)});}
   return route.fulfill({status:503,contentType:'application/json',body:'{}'});
  });
  await page.route(/^(?!https:\/\/touchline\.test\/).*/,r=>r.abort());
  await page.goto('https://touchline.test/#fixtures',{waitUntil:'domcontentloaded'});
  const cards=page.locator('#cards [data-match][data-kickoff]:not([data-kickoff=""])');
  await cards.first().waitFor();
  const times=await cards.evaluateAll(els=>els.map(e=>Date.parse(e.dataset.kickoff)));
  assert.ok(times.length>=2);
  assert.ok(times.every((t,i)=>i===0||t>=times[i-1]),'Kickoff order');
  const eligible=await cards.evaluateAll((els,matches)=>els.map(e=>Number(e.dataset.match)).find(i=>{const m=matches[i];return m&&!m.analysisPending&&!m.predictionReason&&!m.cafShadow&&m.mode!=='shadow'&&Array.isArray(m.probs)&&m.probs.length===3;}),snapshot.matches);
  assert.notEqual(eligible,undefined,'No displayed fixture with usable forecast');
  const missing=await cards.evaluateAll((els,matches)=>els.map(e=>Number(e.dataset.match)).find(i=>matches[i]?.evidenceTier==='not-recorded'),snapshot.matches);
  assert.notEqual(missing,undefined,'Fixture without forecast must remain visible');
  assert.match(await page.locator('#cards [data-match="'+missing+'"]').innerText(),/not recorded|pending|analysis/i);
  await page.locator('#cards [data-match="'+eligible+'"]').click();
  const button=page.locator('#detail [data-analyse]');
  await button.waitFor();
  let release;hold=new Promise(r=>release=r);
  await button.click();
  await page.waitForFunction(()=>document.querySelector('#detail [data-analyse]')?.disabled===true);
  assert.ok(await page.locator('#detail .forecast-review').isVisible());
  release();hold=null;
  await page.waitForFunction(()=>document.querySelector('#detail [data-analyse]')?.disabled===false);
  fail=true;
  await button.click();
  await page.waitForFunction(()=>document.querySelector('#detail [data-analyse]')?.disabled===false);
  assert.ok(await page.locator('#detail .forecast-review').isVisible());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow');
  assert.deepEqual(errors,[]);
  console.log('UI acceptance passed',width,'ordered fixtures',times.length,'schedule requests',requests);
  await page.close();
 }
}finally{await browser.close();}
