import assert from 'node:assert/strict';
import {chromium,firefox,webkit} from 'playwright';
import {page as template} from '../src/generated.mjs';

const now=Date.now();
const matches=[
 {league:'Premier League',providerId:'1001',home:'Arsenal',away:'Chelsea',homeProviderTeamId:'10',awayProviderTeamId:'20',kickoff:new Date(now+3600000).toISOString(),status:'upcoming',verification:{passed:true},analysisPending:false,probs:[.6,.24,.16],model:'venue-poisson-v1',games:[8,8],recommendation:{team:'Arsenal',winProbability:.6,qualifies:true}},
 {league:'Premier League',providerId:'1002',home:'Liverpool',away:'Everton',kickoff:new Date(now-1800000).toISOString(),status:'live',score:[1,0]},
 {league:'La Liga',providerId:'1003',home:'Barcelona',away:'Valencia',kickoff:new Date(now+7200000).toISOString(),status:'upcoming',verification:{passed:true},analysisPending:false,probs:[.55,.25,.2],model:'venue-poisson-v1',games:[8,7],recommendation:{team:'Barcelona',winProbability:.55,qualifies:true}}
];
const snapshot={matches,feed:{online:true,state:'online'},forecastState:'ready',analysedAt:new Date(now).toISOString(),fixtureDate:new Date(now).toISOString(),statsDate:new Date(now).toISOString(),fixtureURL:'https://example.test/fixtures',statsURL:'https://example.test/stats'};

for(const [name,type] of Object.entries({Chromium:chromium,Firefox:firefox,WebKit:webkit})){
 const browser=await type.launch({headless:true});
 try{
  for(const width of [390,768,1280]){
   const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'});
   const page=await context.newPage();
   const errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('https://touchline.test/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:template.replace('__SCHEDULE__',()=>JSON.stringify(snapshot).replace(/</g,'\\u003c'))});
    if(path==='/schedule')return route.fulfill({contentType:'application/json',body:JSON.stringify(snapshot)});
    if(path==='/agents')return route.fulfill({contentType:'application/json',body:JSON.stringify({tasks:{}})});
    if(path==='/news')return route.fulfill({contentType:'application/json',body:JSON.stringify({articles:[]})});
    if(path==='/news-health')return route.fulfill({contentType:'application/json',body:JSON.stringify({state:'waiting'})});
    if(path==='/team-profile')return route.fulfill({contentType:'application/json',body:JSON.stringify({id:'10',name:'Arsenal',players:[{id:'100',name:'Synthetic Player',position:'Forward',statistics:{goals:3}}],honours:[]})});
    if(path==='/profile-history')return route.fulfill({contentType:'application/json',body:JSON.stringify({rows:[]})});
    return route.fulfill({contentType:'application/json',body:'{}'});
   });
   await page.route(/^(?!https:\/\/touchline\.test\/).*/,route=>route.abort());
   await page.goto('https://touchline.test/#fixtures',{waitUntil:'domcontentloaded'});
   const cards=page.locator('#cards [data-match]');
   await cards.first().waitFor();
   assert.ok(await cards.count()>=2,`${name} ${width}px should render synthetic fixtures`);
   async function openFilters(){
    const toggle=page.locator('.filters-wrap > summary');
    if(await toggle.isVisible() && !(await page.locator('#search').isVisible()))await toggle.click();
    await page.locator('#search').waitFor({state:'visible'});
   }
   await openFilters();
   await page.locator('#search').fill('Arsenal');
   assert.equal(await cards.count(),1,`${name} ${width}px team search`);
   await page.locator('#clearFilters').click();
   await openFilters();
   await page.locator('[data-status="live"]').click();
   assert.ok(await page.locator('#search').isVisible(),`${name} ${width}px status filter must preserve filter panel visibility`);
   assert.equal(await cards.count(),1,`${name} ${width}px live status filter`);
   assert.match(await cards.first().innerText(),/Liverpool/);
   assert.match(await cards.first().innerText(),/1/);
   assert.match(await cards.first().innerText(),/0/);
   await openFilters();
   await page.locator('[data-status="all"]').click();
   await openFilters();
   await page.locator('#search').fill('Arsenal');
   await cards.first().locator('.comp').click();
   await page.locator('#matchDetail[open]').waitFor();
   assert.ok(await page.locator('#matchDetail').isVisible(),`${name} ${width}px fixture detail`);
   assert.ok(await page.locator('#detail .forecast-review').isVisible(),`${name} ${width}px prediction detail`);
   assert.match(await page.locator('#detail').innerText(),/60%/);
   await page.locator('#detail [data-team-profile]').first().click();
   await page.waitForFunction(()=>location.hash.startsWith('#team/'));
   await page.locator('#teamProfile').waitFor();
   await page.waitForFunction(()=>document.querySelector('#teamProfile .ath-card'));
   await page.evaluate(()=>{location.hash='#player/Premier%20League/10/100'});
   await page.waitForFunction(()=>location.hash.startsWith('#player/'));
   await page.waitForFunction(()=>document.querySelector('#title')?.textContent==='Synthetic Player');
   await page.getByRole('button',{name:'Open settings'}).click();
   assert.ok(await page.locator('#settingsDialog').isVisible());
   await page.getByRole('button',{name:'Close settings'}).click();
   await page.locator('nav a[href="#agents"]').click();
   await page.waitForFunction(()=>location.hash==='#agents'&&!document.querySelector('#agentsPanel').hidden);
   await page.locator('nav a[href="#news"]').click();
   await page.locator('#newsPanel').waitFor();
   await page.locator('nav a[href="#rank"]').click();
   await page.locator('#rankPanel').waitFor();
   await page.locator('nav a[href="#overview"]').click();
   await page.locator('#overviewPerformance').waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${name} ${width}px horizontal overflow`);
   assert.deepEqual(errors,[],`${name} ${width}px browser errors`);
   console.log(`Browser acceptance passed: ${name}, viewport ${width}x844`);
   await context.close();
  }
 }finally{
  await browser.close();
 }
}
