// Run from app with: node tests/club-switch-capture.mjs <output folder>
// No server. Every request is intercepted, including covers and search.
import {chromium} from 'playwright-core';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {setup} from './club-switch-fixture.mjs';

const out=process.argv[2];
await mkdir(out,{recursive:true});
const {f,script,css,respond,failures}=await setup();
let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:393,height:852},serviceWorkers:'block'});
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url()),path=url.pathname;
  if(path==='/'&&url.origin==='http://localhost')return route.fulfill({contentType:'text/html',body:
   '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="app"></div><div id="toast" role="status"></div><script type="module" src="/app.js"></script>'});
  if(path==='/app.js')return route.fulfill({contentType:'text/javascript',body:script});
  if(path==='/app.css')return route.fulfill({contentType:'text/css',body:css});
  if(path.startsWith('/covers/')||url.hostname==='covers.openlibrary.org')return route.abort(); // App's title-only placeholder
  if(url.origin==='http://localhost'&&/^\/(fonts|img|v3|art)\/[a-z0-9_./-]+$/i.test(path)){
   try{return await route.fulfill({body:await readFile('public'+path),contentType:path.endsWith('woff2')?'font/woff2':'image/'+path.split('.').pop()});}
   catch{return route.abort();}
  }
  try{
   const json=await respond(request.url(),request.postDataJSON()||{});
   return route.fulfill({contentType:'application/json',body:JSON.stringify(json??null),headers:{'access-control-allow-origin':'*'}});
  }catch(error){return route.fulfill({status:400,json:{message:error.message}});}
 });
 const click=s=>page.locator(s).click();
 const shot=async name=>{
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
 };
 const layout=async()=>assert.ok(await page.locator('#switch-book').evaluate(d=>
  d.scrollWidth<=d.clientWidth&&d.querySelector('.switch-copy').scrollWidth<=d.querySelector('.switch-copy').clientWidth&&
  [...d.querySelectorAll('button')].every(b=>{const r=b.getBoundingClientRect();return r.height>=44&&r.bottom<=innerHeight&&r.top>=0&&r.left>=0&&r.right<=innerWidth;})));
 await page.goto('http://localhost/#find');
 await click('[data-tab=me]');await click('#sign-in');
 await page.fill('#account-email [name=email]','host@example.test');await click('#account-email [type=submit]');
 await page.fill('#email-code','0123');await click('#account-code [type=submit]');
 await click('[data-home]');await click('#open-menu');await click('.menu-tools summary');await click('.menu-tools [data-room-tab=manage]');
 await page.fill('#room-book [data-book-query]','East of Eden');
 await click('#room-book [data-book-hit]');
 const ask=async()=>{await click('#room-book [type=submit]');await page.waitForSelector('#switch-question:focus');};
 await ask();await layout();await shot('01-question-393');
 await page.keyboard.press('Escape');
 await ask();await page.setViewportSize({width:320,height:568});
 const large=await page.addStyleTag({content:'html{font-size:150% !important}'});
 await layout();await shot('05-large-text-320');
 await large.evaluate(node=>node.remove());await page.setViewportSize({width:393,height:852});
 failures.set('bookish_set_current_book','fixture failure');
 await click('#switch-book .primary');
 await page.getByText('Try starting again',{exact:true}).waitFor();
 await layout();await shot('02-start-failed-393');
 await click('#switch-book .primary');
 await page.locator('.reading-book h2',{hasText:'East of Eden'}).waitFor();
 await shot('03-book-393');
 await click('#our-shelf');await page.locator('.shelf-history h2',{hasText:'Fourth Wing'}).waitFor();
 await shot('04-shelf-393');
}finally{await browser?.close();await f.db.close();}
