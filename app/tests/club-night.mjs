// Exercise the actual controller and HTML in memory. No network or user session.
import {JSDOM} from 'jsdom';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
registerHooks({load(url,context,next){
 if(url.endsWith('/club-night.css'))return {shortCircuit:true,format:'module',source:''};
 return next(url,context);
}});
const {openNight,nightLinks}=await import('../src/club-night.ts');
const {questions,view}=await import('../src/club-night-views.ts');
const css=readFileSync(new URL('../src/club-night.css',import.meta.url),'utf8');
const date=new Date(Date.now()-60000);
const home={club:{id:'club',name:'Rosewood'},members:[{user_id:'user',display_name:'Iris'},{},{}],
 current_book:{id:'book',title:'Pride and Prejudice'},meetings:[{id:'m',starts_at:date.toISOString(),status:'scheduled'}]};
const future={...home,meetings:[{...home.meetings[0],starts_at:new Date(Date.now()+600000).toISOString()}]};
const initial={title:'Pride and Prejudice',date,name:'Iris',club:'Rosewood',safe:false,pair:false,question:0};
test('safe deck, screen boundaries, and escaping',()=>{
 assert.equal(new Set(questions).size,30);
 for(const q of questions){assert.match(q,/\?$/);assert.doesNotMatch(q,/[\u2014\p{Extended_Pictographic}]/u);}
 assert.match(nightLinks(home),/Play club night/);
 assert.doesNotMatch(view({...initial,pair:true,screen:'write'}),/anonymous/i);
 assert.match(view({...initial,screen:'write',body:'</textarea><img onerror=alert(1)>'}),/&lt;\/textarea&gt;/);
 assert.doesNotMatch(view({...initial,screen:'pass',safe:true,body:'Private line'}),/Private line/);
 assert.match(view({...initial,screen:'pass'}),/Tell us one moment you loved/);
});
function rig(mode='ready'){
 const dom=new JSDOM('<style>'+css+'</style>',{url:'https://localhost',pretendToBeVisual:true});
 const w=dom.window;
 for(const key of ['document','window','Element','HTMLInputElement','localStorage'])globalThis[key]=w[key];
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const calls=[];
 const client={user:{id:'user'},async rpc(name,p){
  calls.push([name,p]);
  if(name==='bookish_my_bookmarks'){
   assert.deepEqual(p,{p_club_id:'club',p_book_id:'book',p_limit:30});
   if(mode==='missing')throw Object.assign(Error('missing'),{status:404});
   if(mode==='broken')throw Error('offline');
   return mode==='empty'?[]:[{page:210,body:'An old thought',id:'one',created_at:'yesterday'}];
  }
  if(mode==='offline')throw Error('offline');
  switch(p.p_action){
   case 'status':return {state:mode==='write'?'write':'ready',starts:mode==='write'?future.meetings[0].starts_at:date.toISOString(),book:'book',pair:mode==='pair'};
   case 'mine':return {state:'write',body:'Draft only'};
   case 'save':return {state:'saved'};
   case 'draw':case 'next':return {state:'card',ref:'ref',body:'A private card',signature:mode==='pair'?'Cleo':undefined};
   case 'check':return {state:'playing'};
   case 'returns':return {state:'returns',lines:['My private note']};
   case 'end':return {state:'closed'};
   default:throw Error('unexpected');
  }
 }};
 const pick=s=>w.document.querySelector(s);
 const click=a=>{const b=pick('[data-play="'+a+'"]');assert.ok(b,a);b.click();};
 const wait=async s=>{for(let i=0;i<200&&!pick(s);i++)await sleep(10);assert.ok(pick(s),s+' '+w.document.body.textContent);};
 const confirm=async()=>{await wait('input');pick('input').value=pin;click('confirm');};
 const pin=String(100000+Math.floor(Math.random()*900000));
 return {w,client,click,wait,confirm,calls,pick,close:()=>{w.close();for(const key of ['document','window','Element','HTMLInputElement','localStorage'])delete globalThis[key];}};
}
for(const mode of ['normal','empty','missing'])test('play, cover, recheck, hands, and read-back: '+mode,async t=>{
 const r=rig(mode);t.after(r.close);
 const {click,wait,confirm,pick,w,client,calls}=r;
 openNight(home,client,'m');await wait('.cn-ready-page');click('draw');await confirm();await wait('.cn-card-page');
 const body=()=>w.document.body.textContent;
 click('menu');click('resume');assert.match(body(),/A private card/);
 w.dispatchEvent(new w.Event('blur'));assert.doesNotMatch(body(),/A private card/);
 click('resume');await confirm();await wait('.cn-ready-page');click('draw');await wait('.cn-card-page');
 assert.equal(calls.filter(x=>x[1].p_action==='status').length,2);
 click('hands');click('more');click('pass');await wait('.cn-pass-page');
 assert.match(body(),mode==='normal'?/An old thought/:/Tell us one moment you loved/);
 const turn=body();click('menu');click('resume');assert.equal(body(),turn);
 click('around');assert.notEqual(body(),turn);
 const next=body();click('menu');click('resume');assert.equal(body(),next);
 const hits=calls.length;click('safe');assert.match(body(),/Would you lend a book full of your notes/);
 click('pass');assert.doesNotMatch(body(),/An old thought|A private card/);
 assert.equal(calls.length,hits);assert.doesNotMatch(JSON.stringify(w.localStorage),/A private card|An old thought/);
 click('end');await confirm();await wait('body:not(:has(dialog))');assert.equal(pick('dialog'),null);
});
test('offline goes straight to safe play without a bookmark call',async t=>{
 const r=rig('offline');t.after(r.close);
 openNight(home,r.client,'m');await r.wait('.cn-error-page');r.click('safe');await r.confirm();
 await r.wait('.cn-hands-page');r.click('pass');assert.equal(r.calls.length,1);
});
test('a late network response cannot uncover a card',async t=>{
 const r=rig();t.after(r.close);
 openNight(home,r.client,'m');await r.wait('.cn-ready-page');r.click('draw');await r.confirm();
 await r.wait('.cn-card-page');let release;
 r.client.rpc=()=>new Promise(resolve=>{release=resolve;});
 r.click('next');r.w.dispatchEvent(new r.w.Event('pagehide'));
 release({state:'card',ref:'new',body:'Late secret'});await sleep(0);
 assert.doesNotMatch(r.w.document.body.textContent,/Late secret|A private card/);
});
test('editing and private returns stay out of shared play',async t=>{
 const r=rig('write');t.after(r.close);
 openNight(future,r.client,'m');await r.wait('textarea');assert.equal(r.pick('textarea').value,'Draft only');
 r.click('save');await r.wait('.cn-saved-page');r.click('back');
 openNight(home,r.client,'returns');assert.doesNotMatch(r.w.document.body.textContent,/My private note/);
 await r.confirm();await r.wait('.cn-returns-page');r.click('safe');
 assert.doesNotMatch(r.w.document.body.textContent,/My private note/);
});
test('writing survives menu, background, and failed save only within the same account',async t=>{
 const r=rig('write');t.after(r.close);
 const {client,click,wait,w,pick,calls}=r;
 openNight(future,client,'m');await wait('textarea');
 const words='Unsaved new opinion';
 pick('textarea').value=words;
 click('menu');assert.equal(pick('[data-play=end]'),null);click('resume');
 assert.equal(pick('textarea').value,words);
 w.dispatchEvent(new w.Event('blur'));assert.equal(pick('textarea'),null);
 assert.doesNotMatch(w.document.body.textContent,/Take the phone back|Unsaved/);
 w.dispatchEvent(new w.Event('focus'));await wait('textarea');
 assert.equal(pick('textarea').value,words);
 const rpc=client.rpc;
 client.rpc=async(name,p)=>{if(p.p_action==='save')throw Error('offline');return rpc(name,p);};
 click('save');await wait('.cn-error-page');assert.match(w.document.body.textContent,/Retry/);
 click('resume');await wait('textarea');assert.equal(pick('textarea').value,words);
 assert.deepEqual(calls.slice(-2).map(c=>[c[1].p_action,c[1].p_body]),[['status',null],['mine',null]]);
 assert.doesNotMatch(JSON.stringify(w.localStorage),/Unsaved/);
 w.dispatchEvent(new w.Event('pagehide'));client.user={id:'new'};w.dispatchEvent(new w.Event('pageshow'));
 assert.equal(pick('dialog'),null);
});
test('a bookmark outage is not an empty shelf',async t=>{
 const r=rig('broken');t.after(r.close);
 openNight(home,r.client,'m');await r.wait('.cn-ready-page');r.click('draw');await r.confirm();
 await r.wait('.cn-card-page');r.click('hands');r.click('pass');await r.wait('.cn-error-page');
 assert.match(r.w.document.body.textContent,/load your bookmarks/);
 r.click('safe');await r.wait('.cn-hands-page');
});
test('wrong PIN, sign out, and set up again',async t=>{
 const r=rig();t.after(r.close);
 const {w,client,wait,pick,click}=r;
 client.signOut=async()=>{client.user=null;};
 openNight(home,client,'returns');await r.confirm();await wait('.cn-returns-page');click('back');
 openNight(home,client,'returns');await wait('input');
 pick('input').value='000000';w.dispatchEvent(new w.Event('blur'));click('confirm');
 await wait('[role=alert]');assert.match(pick('[role=alert]').textContent,/PIN didn’t match/);
 click('forgot');assert.equal(client.user,null);assert.equal(pick('dialog'),null);
 assert.equal(w.localStorage.getItem('bookish.table.user.lock'),null);
 client.user={id:'user'};openNight(home,client,'returns');await wait('input');
 assert.match(w.document.body.textContent,/Set PIN/);
});
test('controller to PGlite, including own signed bookmark contract and private end',async t=>{
 const {fixture,host,reader}=await import('../../tests/backend/helpers/tea-db.mjs');
 const cwd=process.cwd();
 process.chdir(new URL('../../',import.meta.url).pathname);
 const f=await fixture().finally(()=>process.chdir(cwd));t.after(()=>f.db.close());
 if(process.env.BOOKMARK_MIGRATION){
  await f.db.exec(readFileSync(process.env.BOOKMARK_MIGRATION,'utf8'));
  await f.q("update bookish_profiles set display_name='Iris' where id=$1",[reader]);
  await f.rpc(reader,'bookish_leave_bookmark',[f.club,'fourth-wing','Just mine',210,'Iris',false,null]);
 }else{
  await f.db.exec(`create table public.test_marks(id uuid default gen_random_uuid(),owner uuid,club uuid,book text,page int,body text,created_at timestamptz default now());
   create function public.bookish_my_bookmarks(p_club_id uuid,p_book_id text,p_limit int)
   returns table(id uuid,page int,body text,created_at timestamptz) language sql security definer as $$
    select id,page,body,created_at from public.test_marks where owner=auth.uid() and club=p_club_id and book=p_book_id limit p_limit
   $$;`);
  await f.q("insert into test_marks(owner,club,book,page,body) values ($1,$2,'fourth-wing',210,'Just mine')",[reader,f.club]);
 }
 const m=await f.rpc(host,'bookish_schedule_meeting',[f.club,new Date(Date.now()+600000).toISOString(),'Friday','Home',null]);
 const r=rig();t.after(r.close);
 const client={user:{id:reader},async rpc(name,p){
  if(name==='bookish_my_bookmarks'){
   assert.equal(p.p_book_id,'fourth-wing');assert.equal(p.p_club_id,f.club);
   return f.as(reader,'select * from bookish_my_bookmarks($1,$2,$3)',[p.p_club_id,p.p_book_id,p.p_limit]);
  }
  return f.rpc(reader,name,[p.p_club,p.p_meeting,p.p_action,p.p_phone,p.p_ref,p.p_body,p.p_consent]);
 }};
 const room=await f.rpc(reader,'bookish_club_home',[f.club]);
 openNight(room,client,m);await r.wait('textarea');
 r.pick('textarea').value='A thought for the table';r.click('save');await r.wait('.cn-saved-page');r.click('back');
 await f.rpc(reader,'bookish_log_reading',[f.club,'fourth-wing',210,true,false]);
 room.meetings[0].starts_at=date.toISOString();
 await f.q('update bookish_night.games set starts=$1 where meeting=$2',[date.toISOString(),m]);
 openNight(room,client,m);await r.wait('.cn-ready-page');r.click('draw');await r.confirm();
 await r.wait('.cn-card-page');
 const first=r.pick('.cn-quote').textContent;
 function restart(){
  r.w.dispatchEvent(new r.w.Event('pagehide'));
  assert.equal(r.pick('.cn-quote'),null);
  r.pick('dialog').close();r.pick('dialog').remove();
  openNight(room,client,m);assert.equal(r.pick('.cn-quote'),null);
 }
 restart();await r.wait('.cn-ready-page');assert.equal(r.pick('.cn-quote'),null);
 r.click('draw');await r.wait('[data-play=forgot]');await r.confirm();await r.wait('.cn-card-page');
 assert.equal(r.pick('.cn-quote').textContent,first);
 await f.rpc(reader,'bookish_log_reading',[f.club,'fourth-wing',80,false,false]);
 restart();await r.wait('.cn-safe-page');assert.equal(r.pick('[data-play=draw]'),null);assert.equal(r.pick('.cn-quote'),null);
 await f.rpc(reader,'bookish_log_reading',[f.club,'fourth-wing',210,true,false]);
 r.click('resume');await r.wait('.cn-ready-page');r.click('draw');await r.confirm();await r.wait('.cn-card-page');
 r.click('menu');r.click('resume');r.click('menu');r.click('report');await r.wait('.cn-card-page');
 r.click('hands');r.click('pass');await r.wait('.cn-pass-page');
 assert.match(r.w.document.body.textContent,/Just mine/);
 r.click('end');await r.confirm();await r.wait('body:not(:has(dialog))');
 assert.deepEqual(await f.q('select * from bookish_night.cards'),[]);
 assert.equal((await f.q('select * from bookish_night.reports')).length,1);
});

test('signed card keeps signature, reference, and heading focus through menu',async t=>{
 const r=rig('pair');t.after(r.close);
 openNight(home,r.client,'m');await r.wait('.cn-ready-page');
 assert.match(r.w.document.body.textContent,/Back to Meet/);
 r.click('draw');await r.confirm();await r.wait('.cn-card-page');
 r.click('menu');r.click('resume');
 assert.match(r.w.document.body.textContent,/Cleo/);
 assert.equal(r.w.document.activeElement,r.pick('h1'));
 r.click('next');assert.equal(r.calls.at(-1)[1].p_ref,'ref');
 await r.wait('.cn-card-page');
});
test('cutoff while in menu discards the draft, and exit does not persist edits',async t=>{
 const r=rig('write');t.after(r.close);
 openNight(future,r.client,'m');await r.wait('textarea');
 assert.equal(r.pick('textarea').getAttribute('aria-label'),'Anonymous take');
 r.pick('textarea').value='New private thought';r.click('back');
 openNight(future,r.client,'m');await r.wait('textarea');
 assert.equal(r.pick('textarea').value,'Draft only');
 r.pick('textarea').value='New private thought';r.click('menu');
 t.mock.method(Date,'now',()=>Date.parse(future.meetings[0].starts_at));
 r.click('resume');await r.wait('.cn-closed-page');
 assert.doesNotMatch(r.w.document.body.textContent,/New private thought/);
});
