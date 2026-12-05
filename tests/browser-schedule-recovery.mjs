import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {page as template} from '../src/generated.mjs';
const browser=await chromium.launch({headless:true});
try{
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let release;const delayed=new Promise(r=>release=r);
  let response={status:503,body:'Unavailable'};
  await page.route('https://touchline.test/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path==='/')return route.fulfill({contentType:'text/html',body:template.replace('__SCHEDULE__',JSON.stringify({matches:[],feed:{state:'waiting'}}))});
   if(path==='/schedule'){await delayed;return route.fulfill({status:response.status,contentType:'application/json',body:response.body});}
   return route.fulfill({status:503,body:'Unavailable'});
  });
  await page.route(/^(?!https:\/\/touchline\.test\/).*/,r=>r.abort());
  await page.goto('https://touchline.test/#fixtures',{waitUntil:'domcontentloaded'});
  await page.getByText('Loading fixtures…',{exact:true}).waitFor();
  release();
  await page.getByText('Fixture data is temporarily unavailable. Retrying automatically.',{exact:true}).waitFor();
  response={status:200,body:JSON.stringify({matches:[],feed:{online:true,state:'online',checkedAt:new Date().toISOString()}})};
  await page.evaluate(()=>refresh());
  await page.waitForFunction(()=>!document.querySelector('#cards').textContent.includes('temporarily unavailable')&&!document.querySelector('#cards').textContent.includes('Loading fixtures'));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Browser recovery passed at width',width);
 }
}finally{await browser.close();}
