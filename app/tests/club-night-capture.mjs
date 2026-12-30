// Local Chrome capture. Run from app/ with a destination outside the checkout.
// Chrome sees only intercepted local files, the real modal, and a fixture RPC.
import {createRequire} from 'node:module';
import {stripTypeScriptTypes} from 'node:module';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const dest=resolve(process.argv[2]||'../../out/screens');
await mkdir(dest,{recursive:true});
const origin='http://localhost';
const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${['styles','community','tea','compositions','v3','finder','readable','club-night'].map(x=>'<link rel="stylesheet" href="/src/'+x+'.css">').join('')}
<body><script type="module">
import {openNight,nightLinks} from '/src/club-night.ts';
const user={id:'iris'};
window.start=(mode)=>{
 const future=['write','empty','pair','meet','failed','closed','revise'].includes(mode);
 const d=new Date();d.setDate(d.getDate()+(5-d.getDay()+7)%7+7);d.setHours(19,0,0,0);
 const starts=future?d.toISOString():new Date(Date.now()-120000).toISOString();
 const home={club:{id:'club',name:'Rosewood'},current_book:{id:'book',title:'Pride and Prejudice'},members:[{user_id:user.id,display_name:'Iris'},{}],meetings:[{id:'m',starts_at:starts,status:'scheduled'}]};
 const pair=mode.startsWith('pair');
 if(!pair)home.members.push({});
 const client={user,async rpc(name,p){
  if(mode==='waiting')return new Promise(()=>{});
  if(mode==='failed'&&p.p_action==='save')throw Error('offline');
  if(mode==='bookmark-error'&&name==='bookish_my_bookmarks')throw Error('offline');
  if(mode==='error')throw Error('offline');
  if(name==='bookish_my_bookmarks')return mode==='missing'?[]:[{id:'one',page:210,body:'I owe Darcy an apology. I’m still not giving him one.',created_at:'yesterday'}];
  switch(p.p_action){
   case 'status':return {state:mode==='sealed'?'safe':future?'write':'ready',starts,book:'book',pair};
   case 'mine':return {state:'write',body:mode==='empty'?null:'Charlotte made the smartest match in the whole book.'};
   case 'draw':return {state:'card',body:'Mr. Bennet is hilarious until you picture being his wife.',ref:'one',signature:pair?'Cleo':undefined};
   case 'check':return {state:'playing'};
   case 'returns':return {state:'returns',lines:mode==='returns-empty'?[]:['Charlotte made the smartest match in the whole book.']};
   case 'save':return {state:mode==='closed'?'closed':mode==='revise'?'revise':'saved'};
   case 'withdraw':return {state:'withdrawn'};
   default:return {state:'closed'};
  }
 }};
 document.body.innerHTML='<dialog open id="detail" data-community><section style="padding:16px">'+nightLinks(home)+'</section></dialog>';
 if(mode==='meet')return;
 openNight(home,client,mode.startsWith('returns')?'returns':'m');
};
</script></body></html>`;
const browser=await chromium.launch({headless:true,...(process.env.CHROME_HEADLESS_SHELL?{executablePath:process.env.CHROME_HEADLESS_SHELL}:{channel:'chrome'})});
try{
 const page=await browser.newPage({viewport:{width:375,height:812},reducedMotion:'reduce'});
 page.setDefaultTimeout(4500);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin)return route.abort();
  if(u.pathname==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
  const path=u.pathname;
  const file=path.startsWith('/src/')?'.'+path:path.startsWith('/data/')?'..'+path:'public'+path;
  const ext=extname(path);
  try{
   let body=await readFile(file);
   if(ext==='.ts')body=stripTypeScriptTypes(body.toString().replace("import './club-night.css';",''));
   await route.fulfill({body,contentType:({'.ts':'text/javascript; charset=utf-8','.json':'application/json','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp'})[ext]||'image/png'});
  }catch{await route.fulfill({status:404});}
 });
 const go=async mode=>{await page.goto(origin);await page.evaluate(m=>window.start(m),mode);};
 const click=a=>page.locator('[data-play="'+a+'"]').first().click();
 const pin=String(100000+Math.floor(Math.random()*900000));
 const confirm=async()=>{await page.locator('input').fill(pin);await click('confirm');};
 async function shot(file,state){
  const root=page.locator(state==='meet'?'.cn-meet-links':'#club-night');
  if(state!=='meet')await page.locator('.cn-'+state+'-page').waitFor();
  await root.waitFor();
  const tree=await root.ariaSnapshot();
  assert.match(tree,/button "/);
  if(state!=='meet')assert.match(tree,/heading .+level=1/);
  if(state==='write')assert.match(tree,/textbox "(Signed surprise|Anonymous take)"/);
  if(state==='hands')assert.match(tree,/Fist for no[\s\S]*Palm for yes/);
  if(state==='meet'){
   const links=await root.locator('.text-button').evaluateAll(bs=>bs.map(b=>[getComputedStyle(b).color,b.offsetTop,b.offsetHeight]));
   assert.equal(links[0][0],'rgb(73, 13, 43)');
   assert.ok(links[1][1]>=links[0][1]+links[0][2]);
  }
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()));});
  assert.ok(await root.evaluate(d=>d.scrollWidth<=d.clientWidth+1),file);
  await page.screenshot({path:resolve(dest,file+'.png'),animations:'disabled'});
 }
 await go('meet');await shot('01-meet','meet');
 for(const mode of ['empty','write','pair']){
  await go(mode);await shot('02-'+mode,'write');
  if(mode==='write'){await click('save');await shot('02-saved','saved');}
  if(mode==='pair'){await click('withdraw');await shot('02-withdrawn','withdrawn');}
 }
 await go('ready');await shot('03-table','ready');await click('draw');await shot('03-lock','unlock');await confirm();
 await shot('04-bowl','card');await click('menu');await shot('04-menu','menu');
 await click('resume');await click('hands');await shot('05-hands','hands');
 await click('pass');await shot('06-read','pass');await click('around');await shot('06-turn','pass');await click('safe');await click('pass');await shot('06-title','pass');
 for(const mode of ['pair-play','missing']){
  await go(mode);await click('draw');await confirm();
  if(mode==='pair-play'){await shot('04-pair','card');await click('back');await shot('04-cover','cover');}
  else{await click('hands');await click('pass');await shot('06-empty','pass');}
 }
 await go('returns');await confirm();await shot('returns','returns');
 await go('sealed');await shot('sealed','safe');await go('error');await shot('error','error');
 await go('returns-empty');await shot('unlock','unlock');
 await page.locator('input').fill('000000');await click('confirm');await page.locator('[role=alert]').waitFor();await shot('wrong-pin','unlock');
 await go('returns-empty');await confirm();await shot('returns-empty','returns');
 await go('bookmark-error');await click('draw');await confirm();await click('hands');await click('pass');await shot('06-error','error');
 for(const mode of ['failed','closed','revise']){
  await go(mode);await click('save');await shot('02-'+mode,mode==='failed'?'error':mode==='revise'?'write':'closed');
 }
 await go('waiting');await shot('waiting','waiting');
 await go('write');await click('menu');await shot('02-menu','menu');
 for(const width of [320,430]){
  await page.setViewportSize({width,height:440});await go('write');
  await page.evaluate(()=>{document.documentElement.style.fontSize='24px';});
  await page.locator('textarea').focus();await shot('large-'+width,'write');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.dataset.play),'save');
  await page.locator('[data-play=save]').scrollIntoViewIfNeeded();
  await page.setViewportSize({width,height:812});
  await go('ready');await page.evaluate(()=>{document.documentElement.style.fontSize='24px';});
  await shot('table-'+width,'ready');await click('draw');await confirm();
  await shot('card-'+width,'card');await click('hands');await shot('hands-'+width,'hands');
  await click('pass');await shot('read-'+width,'pass');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
