// Run from app with: node tests/sealed-bookmark-capture.mjs <output folder>
// The built app in Chrome, on the real database code in memory. Every request is intercepted.
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {setup} from './club-switch-fixture.mjs';
import {host as iris,reader as cleo,other as mina,outside as wren} from '../../tests/backend/helpers/tea-db.mjs';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const out=process.argv[2],book='fourth-wing',words='Nobody warned me about the last line on this page.';
await mkdir(out,{recursive:true});
const {f,script,css,respond}=await setup(),key=[f.club,book];
for(const [u,n] of [[iris,'Iris'],[cleo,'Cleo'],[mina,'Mina'],[wren,'Wren']])await f.q('update bookish_profiles set display_name=$1 where id=$2',[n,u]);
const log=(u,page)=>f.rpc(u,'bookish_log_reading',[...key,page,false,false]);
const leave=async(page,different=false,body=words)=>(await f.rpc(iris,'bookish_leave_bookmark',[...key,body,page,'Iris',different,null])).id;
await log(iris,210);await log(cleo,164);
const browser=await chromium.launch({channel:'chrome',headless:true}),errors=[],heard=[];
async function phone(user,platform='web',width=375){
 const context=await browser.newContext({viewport:{width,height:812},deviceScaleFactor:2,serviceWorkers:'block'});
 const page=await context.newPage(),state={offline:false};
 page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(platform=>{
  localStorage.setItem('bookish.welcomeSeen','true');window.sent=[];
  if(platform==='web'){navigator.share=async o=>{window.sent.push(o);};return;}
  window.CapacitorCustomPlatform={name:platform};
  const store=new Map([['bookish.welcomeSeen','true']]),methods={Preferences:['get','set','remove'],Share:['share'],CapacitorHttp:['request'],BookishMessages:['share','updateWidgets','clearWidgets'],App:['addListener','getLaunchUrl','minimizeApp'],LocalNotifications:['addListener']};
  window.Capacitor={PluginHeaders:Object.entries(methods).map(([name,m])=>({name,methods:m.map(name=>({name,rtype:name==='addListener'?'callback':'promise'}))})),
   nativeCallback:(p,m,o,done)=>{if(o.eventName==='appUrlOpen')window.tapCard=url=>done({url});return 'x';},
   nativePromise:async(plugin,method,o={})=>{
    if(plugin==='Preferences'){if(method==='get')return {value:store.get(o.key)??null};store.set(o.key,o.value);return {};}
    if(plugin==='CapacitorHttp'){const r=await fetch(o.url,{method:o.method,headers:o.headers,...(o.method==='GET'?{}:{body:JSON.stringify(o.data||{})})});return {status:r.status,data:await r.json()};}
    if(method==='share'){window.sent.push(plugin==='Share'?o:o.card);return {status:'sent'};}
    return {};
   }};
 },platform);
 await page.route('**/*',async route=>{
  const r=route.request(),url=new URL(r.url()),path=url.pathname;
  if(path==='/app/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="app"></div><div id="toast" role="status"></div><script type="module" src="/app.js"></script>'});
  if(path==='/app.js')return route.fulfill({contentType:'text/javascript',body:script});
  if(path==='/app.css')return route.fulfill({contentType:'text/css',body:css});
  const file=path.replace(/^\/app/,'');
  if(url.origin==='http://localhost'&&/^\/(fonts|img|v3|art|covers|data)\/[a-z0-9_./-]+$/i.test(file)&&!file.endsWith('books.json')){
   try{return await route.fulfill({body:await readFile('public'+file),contentType:file.endsWith('woff2')?'font/woff2':file.endsWith('json')?'application/json':'image/'+file.split('.').pop()});}catch{return route.abort();}
  }
  if(state.offline||url.hostname==='covers.openlibrary.org')return route.abort('internetdisconnected');
  try{const json=await respond(r.url(),r.postDataJSON()||{},user);if(user!==iris)heard.push([user,path.split('/').pop(),JSON.stringify(json??null)]);return route.fulfill({json:json??null});}
  catch(e){return route.fulfill({status:400,json:{message:e.message}});}
 });
 const click=s=>page.locator(s).first().click();
 const shot=async(name,wait='.sealed-page h1')=>{
  await page.locator(wait).first().waitFor();await page.locator('#toast.visible').waitFor({state:'hidden'}).catch(()=>{});
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].filter(i=>i.offsetParent).map(i=>i.decode().catch(()=>{})));});
  assert.ok(await page.evaluate(()=>document.querySelector('#detail').scrollWidth<=innerWidth),name+' fits');
  await page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
 };
 const signIn=async()=>{await page.fill('#account-email [name=email]','reader@example.test');await click('#account-email [type=submit]');await page.fill('#email-code','0123');await click('#account-code [type=submit]');};
 const enter=async(hash='')=>{await page.goto('http://localhost/app/'+(hash||'#find'));};
 const club=async()=>{await enter();await click('[data-tab=me]');await click('#sign-in');await signIn();await click('[data-home]');};
 return {page,state,click,shot,signIn,enter,club,close:()=>context.close()};
}
const link=id=>'#message=bookmark/'+id;
try{
 // Iris leaves a bookmark and sends it.
 const a=await phone(iris,'ios');await a.club();await a.click('#new-take');
 await a.page.fill('#room-take [name=body]',words);await a.click('#room-take [type=submit]');
 await a.shot('01-send-button','[data-seal]');
 await a.click('[data-seal]');await a.shot('02-send-iphone','#send-imessage-card');
 await a.click('#send-imessage-card');await a.click('#send-message-card');await a.page.waitForFunction(()=>window.sent.length===2);
 const sent=await a.page.evaluate(()=>window.sent),id=sent[0].id;
 assert.deepEqual(sent[0],{kind:'bookmark',id,from:'Iris',sealed:true});
 assert.equal(sent[1].url,'https://meetbookish.com/app/#message=bookmark/'+id);
 assert.doesNotMatch(JSON.stringify(sent),/warned|210|page/i);
 const w=await phone(iris);await w.club();await w.click('[data-seal]');await w.shot('03-send-web','#send-message-card');await w.close();
 // Ahead of her own page, the button is still there right after posting.
 await a.click('#back-club-home');await a.click('[data-room-tab=tea]');await a.click('#new-take');
 await a.page.fill('#room-take [name=page]','300');await a.page.fill('#room-take [name=body]','For later.');await a.click('#room-take [type=submit]');
 await a.shot('04-ahead-of-yourself','.bookmark-quiet [data-seal]');await a.close();
 // A different edition waits for the last page, and the writer is told so before sending.
 const e=await phone(iris,'ios');await e.club();await e.click('#new-take');
 await e.page.fill('#room-take [name=body]','My copy is the big one.');await e.page.check('#room-take [name=different]');await e.click('#room-take [type=submit]');
 await e.page.getByText('It opens here when you finish the book.').waitFor();await e.shot('21-saved-different-edition','.bookmark-quiet [data-seal]');
 await e.click('.bookmark-quiet [data-seal]');await e.page.getByText('when they finish the book').waitFor();await e.shot('22-send-different-edition','#send-imessage-card');
 // Offline at the last check, then taken back while the preview is still open.
 const back=await leave(210,false,'On second thought.');await e.click('#back-club-home');await e.click('[data-room-tab=tea]');await e.click(`[data-seal="${back}"]`);await e.page.locator('#send-imessage-card').waitFor();
 e.state.offline=true;await e.click('#send-imessage-card');await e.page.getByText('nothing was sent').waitFor();await e.shot('23-send-offline','#send-imessage-card');e.state.offline=false;
 await f.rpc(iris,'bookish_bookmark_action',[back,'delete']);
 await e.click('#send-imessage-card');await e.page.getByText('can’t be sent anymore').waitFor();await e.shot('24-taken-back','.bookmark-room');
 assert.equal(await e.page.evaluate(()=>window.sent.length),0);await e.close();
 // Cleo is on page 164. She taps the card.
 const c=await phone(cleo,'ios');await c.club();
 await c.page.evaluate(id=>window.tapCard('bookish://message/bookmark/'+id),id);
 await c.shot('05-not-there-yet','.sealed-page #log-page');
 await c.click('#log-page');await c.shot('06-log-page','#room-reading');
 await c.page.fill('#room-reading [name=page]','200');await c.click('#room-reading [type=submit]');
 await c.page.getByText('You’re on page 200.').waitFor();
 assert.ok(!heard.some(([,,x])=>/warned/.test(x)),'not one answer to Cleo held the words before page 210');
 await c.click('#log-page');await c.page.fill('#room-reading [name=page]','210');await c.click('#room-reading [type=submit]');
 await c.page.getByText('You made it. Iris’s bookmark is open.').waitFor();await c.shot('07-it-opens','.bookmark-thread .bookmark-note');assert.match(await c.page.locator('.bookmark-thread').innerText(),/Nobody warned me/);await c.close();
 // Already there, on the web, starting signed out.
 const d=await phone(cleo);await d.enter(link(id));await d.shot('08-signed-out','#account-email');await d.signIn();await d.shot('09-already-there','.bookmark-thread .bookmark-note');await d.close();
 // Not in the club, then in with a code.
 const x=await phone(wren);await x.enter(link(id));await x.signIn();await x.shot('10-not-in-club','.sealed-page #redeem-invite');
 const code=await f.rpc(iris,'bookish_create_invite',[f.club,10,7]);await x.click('#detail #redeem-invite');await x.page.fill('[name=code]',code);await x.click('#account-invite [type=submit]');
 await x.click('#moment-continue');await x.shot('11-joined-and-back','.sealed-page #log-page');await x.close();
 // Offline, then back.
 const o=await phone(cleo,'ios');await o.club();o.state.offline=true;await o.page.evaluate(id=>window.tapCard('bookish://message/bookmark/'+id),id);
 await o.shot('12-offline','#retry-sealed');o.state.offline=false;await o.click('#retry-sealed');await o.page.locator('.bookmark-thread').waitFor();await o.close();
 // Different editions, blocked, hidden, deleted, and finished.
 const open=async(name,target,user=mina)=>{const p=await phone(user);await p.enter(link(target));await p.signIn();await p.shot(name);await p.close();};
 await open('13-different-edition',await leave(210,true));
 await log(mina,210);const away=await leave(210);await f.rpc(mina,'bookish_bookmark_action',[away,'hide']);await open('14-you-hid-it',away);
 await f.rpc(mina,'bookish_bookmark_action',[id,'block']);await open('15-blocked',id);
 await f.rpc(iris,'bookish_bookmark_action',[id,'delete']);await open('16-deleted',id,cleo);
 const last=await leave(210);await f.rpc(iris,'bookish_finish_book',key);await open('17-book-finished',last,cleo);
 for(const [who,name,x] of heard)if(name!=='bookish_bookmarks')assert.doesNotMatch(x,/warned me/,who+' '+name);
 assert.deepEqual(errors,[]);console.log('Captured every state.');
}finally{await browser.close();await f.db.close();}
