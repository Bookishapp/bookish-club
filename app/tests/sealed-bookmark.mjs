// The built app and the real database code, in memory: one reader sends, friends tap.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setup} from './club-switch-fixture.mjs';
import {host as iris,reader as cleo,other as mina,outside as wren} from '../../tests/backend/helpers/tea-db.mjs';
const words='Nobody warned me about this line.',book='fourth-wing';
let f,script,respond,key;
before(async()=>{
 ({f,script,respond}=await setup());key=[f.club,book];
 for(const [u,n] of [[iris,'Iris'],[cleo,'Cleo'],[mina,'Mina'],[wren,'Wren']])await f.q('update bookish_profiles set display_name=$1 where id=$2',[n,u]);
});
after(()=>f.db.close());
const log=(u,page)=>f.rpc(u,'bookish_log_reading',[...key,page,false,false]);
const said={};
const leave=async(page=210,different=false)=>{
 await f.q('delete from bookish_private.tea_post_events'); // Ten a minute is the real limit.
 const body=words+' '+Object.keys(said).length,{id}=await f.rpc(iris,'bookish_leave_bookmark',[...key,body,page,'Iris',different,null]);
 said[id]=body;return id;
};
const link=id=>'#message=bookmark/'+id,tapped=id=>'bookish://message/bookmark/'+id;
async function phone(t,user,{platform='web',hash='#find'}={}){
 const {window:w}=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'http://localhost/'+hash,runScripts:'outside-only',pretendToBeVisual:true});
 t.after(()=>w.close());
 const heard=[],shares=[],cards=[],state={offline:false,ended:false,status:'sent',tap:null};
 w.scrollTo=()=>{};w.AbortSignal=AbortSignal;w.TextEncoder=TextEncoder;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.localStorage.setItem('bookish.welcomeSeen','true');
 const answer=async(url,body)=>{
  if(state.offline)throw TypeError('Failed to fetch');
  if(state.ended&&url.includes('/rest/')){state.ended=false;return {status:401,data:{message:'JWT expired'}};}
  if(url.includes('/rest/v1/bookish_books'))return {status:200,data:[]};
  try{const data=await respond(url,body,user)??null;heard.push(JSON.stringify([url.split('/').pop(),data]));return {status:200,data:JSON.parse(JSON.stringify(data))};}
  catch(e){return {status:400,data:{message:e.message}};}
 };
 w.fetch=async(url,o={})=>{const r=await answer(String(url),JSON.parse(o.body||'{}'));return Response.json(r.data,{status:r.status});};
 if(platform==='web')w.navigator.share=async o=>{shares.push(o);};
 else{
  const store=new Map([['bookish.welcomeSeen','true']]),methods={Preferences:['get','set','remove'],Share:['share'],CapacitorHttp:['request'],BookishMessages:['share','updateWidgets','clearWidgets'],App:['addListener','getLaunchUrl','minimizeApp'],LocalNotifications:['addListener']};
  w.CapacitorCustomPlatform={name:platform};
  w.Capacitor={PluginHeaders:Object.entries(methods).map(([name,m])=>({name,methods:m.map(name=>({name,rtype:name==='addListener'?'callback':'promise'}))})),
   nativeCallback:(p,m,o,done)=>{if(o.eventName==='appUrlOpen')state.tap=url=>done({url});return 'x';},
   nativePromise:async(plugin,method,o={})=>{
    if(plugin==='Preferences'){if(method==='get')return {value:store.get(o.key)??null};store.set(o.key,o.value);return {};}
    if(plugin==='CapacitorHttp')return answer(o.url,o.data||{});
    if(plugin==='BookishMessages'&&method==='share'){cards.push(o.card);return {status:state.status};}
    if(plugin==='Share')shares.push(o);
    return {};
   }};
 }
 const el=s=>w.document.querySelector(s),text=()=>el('#detail')?.textContent||'';
 const wait=async(fn,label=String(fn))=>{for(let i=0;i<500;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error(label+' | '+text().slice(0,400));};
 const click=async s=>{s='#detail '+s;await wait(()=>el(s),s);el(s).click();};
 const put=(s,v)=>{const n=el('#detail '+s);n.value=v;n.dispatchEvent(new w.Event('input',{bubbles:true}));};
 const submit=async s=>{await wait(()=>el('#detail '+s),s);el('#detail '+s).requestSubmit();};
 const signIn=async()=>{await wait(()=>el('#account-email'),'email');put('[name=email]','reader@example.test');await submit('#account-email');await wait(()=>el('#account-code'),'code');put('[name=token]','0123');await submit('#account-code');};
 const says=async(re)=>wait(()=>re.test(text())&&!el('[aria-busy=true]'),String(re));
 const toast=()=>el('#toast').textContent;
 w.eval('(()=>{'+script+'\n})();');
 const club=async()=>{await wait(()=>el('[data-tab=me]'),'app');el('[data-tab=me]').click();await wait(()=>el('#sign-in'),'sign in');el('#sign-in').click();await signIn();await wait(()=>el('[data-home]'),'club');el('[data-home]').click();await wait(()=>el('#detail .bookmark-room'),'room');await wait(()=>!el('[aria-busy=true]'),'ready');};
 return {w,el,text,wait,click,put,submit,signIn,says,toast,club,heard,shares,cards,state};
}
// Nothing the phone was sent, and nothing on its screen, holds those words or that page.
const silent=(p,id)=>{const all=p.heard.join('\n')+p.text();assert.ok(!all.includes(said[id]||words),'words');assert.ok(!/page 210/i.test(p.text()),'page');};

test('the check: a friend behind that page learns nothing, then logs it, and it opens',async t=>{
 await log(iris,210);await log(cleo,164);
 const a=await phone(t,iris,{platform:'ios'});await a.club();
 await a.click('#new-take');await a.wait(()=>a.el('#room-take'));a.put('[name=body]',words);await a.submit('#room-take');
 await a.click('[data-seal]');await a.click('#send-imessage-card');await a.wait(()=>a.cards.length);
 const card={...a.cards[0]};assert.deepEqual(card,{kind:'bookmark',id:card.id,from:'Iris',sealed:true});
 await a.wait(()=>/still sealed/.test(a.toast()));
 const c=await phone(t,cleo,{platform:'ios'});await c.club();c.state.tap(tapped(card.id));
 await c.says(/Iris left you a bookmark\..*You’re on page 164/);silent(c);
 await c.click('#log-page');c.put('[name=page]','209');await c.submit('#room-reading');await c.says(/You’re on page 209/);silent(c);
 await c.click('#log-page');await c.wait(()=>c.el('#room-reading'));await c.click('#back-club-home');await c.says(/Iris left you a bookmark/);
 await c.click('#log-page');c.put('[name=page]','210');await c.submit('#room-reading');
 await c.wait(()=>c.el('.bookmark-thread .bookmark-note'),'it opens');assert.match(c.text(),/Nobody warned me/);
 assert.equal(c.toast(),'You made it. Iris’s bookmark is open.');
});
test('Android and the web share a plain link that says who and nothing else',async t=>{
 await log(iris,210);await leave();
 for(const platform of ['android','web']){
  const a=await phone(t,iris,{platform});await a.club();await a.click('[data-seal]');
  await a.wait(()=>a.el('#send-message-card'));assert.equal(a.el('#send-imessage-card'),null);
  await a.click('#send-message-card');await a.wait(()=>a.shares.length);
  const [s]=a.shares;assert.match(s.url,/^https:\/\/meetbookish\.com\/app\/#message=bookmark\/[0-9a-f-]{36}$/);
  assert.match(s.text,/^Iris left you a sealed bookmark/);assert.doesNotMatch(JSON.stringify(s),/warned|210|Fourth/);
 }
});
test('only your own bookmark can be sent, right after you leave it, and never once it is gone',async t=>{
 await log(iris,210);await log(cleo,300);const id=await leave();
 const c=await phone(t,cleo);await c.club();assert.ok(c.el('.bookmark-note'));assert.equal(c.el('[data-seal]'),null);
 const a=await phone(t,iris,{platform:'ios'});await a.club();
 await f.rpc(iris,'bookish_bookmark_action',[id,'delete']);
 await a.click(`[data-seal="${id}"]`);await a.wait(()=>/can’t be sent anymore/.test(a.text()));assert.equal(a.el(`[data-seal="${id}"]`),null);
 await a.click('#new-take');await a.wait(()=>a.el('#room-take'));a.put('[name=page]','400');a.put('[name=body]','For later.');await a.submit('#room-take');
 await a.click('.bookmark-quiet [data-seal]');await a.click('#send-imessage-card');await a.wait(()=>/still sealed/.test(a.toast()));
 a.state.status='failed';await a.click('#send-imessage-card');await a.wait(()=>/Messages couldn’t send it/.test(a.text()));assert.ok(a.el('#send-message-card'));
});
test('taken back while the preview is open: neither button sends it, and the preview clears and says why',async t=>{
 await log(iris,210);
 for(const [platform,button] of [['ios','#send-imessage-card'],['ios','#send-message-card'],['android','#send-message-card'],['web','#send-message-card']]){
  const id=await leave(),a=await phone(t,iris,{platform});await a.club();
  await a.click(`[data-seal="${id}"]`);await a.wait(()=>a.el(button));
  await f.rpc(iris,'bookish_bookmark_action',[id,'delete']);
  await a.click(button);await a.says(/no longer in your club, so it can’t be sent anymore/);
  assert.deepEqual([a.cards.length,a.shares.length],[0,0],platform+' '+button);
  assert.equal(a.el('.sealed-letter'),null);assert.ok(a.el('.bookmark-room'));assert.equal(a.el(`[data-seal="${id}"]`),null);
  assert.doesNotMatch(a.toast(),/Sent|ready/);
 }
});
test('no connection at the last check: nothing goes out, the preview stays, and the same button works after',async t=>{
 await log(iris,210);const id=await leave();
 const a=await phone(t,iris,{platform:'ios'});await a.club();await a.click(`[data-seal="${id}"]`);
 for(const [button,sent] of [['#send-imessage-card',a.cards],['#send-message-card',a.shares]]){
  await a.wait(()=>a.el(button));a.state.offline=true;await a.click(button);await a.says(/nothing was sent. Check your connection, then try again/);
  assert.equal(sent.length,0);assert.ok(a.el('.sealed-letter'));
  a.state.offline=false;await a.click(button);await a.wait(()=>sent.length===1);await a.wait(()=>!a.el('[aria-busy=true]'));
 }
 // Closing the preview during the check means no.
 const w=a.w.Capacitor.nativePromise;let go;const held=new Promise(r=>{go=r;});
 a.w.Capacitor.nativePromise=async(p,m,o)=>{if(o?.url?.endsWith('bookish_sealed_bookmark'))await held;return w(p,m,o);};
 await a.click('#send-imessage-card');a.el('#detail').oncancel();go();await new Promise(r=>setTimeout(r,80));
 assert.equal(a.cards.length,1);
});
test('out of the club, or the read is over: the preview says which, and sends nothing',async t=>{
 await log(iris,210);await log(cleo,210);
 await f.q('delete from bookish_private.tea_post_events');
 const mine=async()=>(await f.rpc(cleo,'bookish_leave_bookmark',[...key,'Mine.',100,'Cleo',false,null])).id;
 const one=await mine(),c=await phone(t,cleo,{platform:'ios'});await c.club();await c.click(`[data-seal="${one}"]`);await c.wait(()=>c.el('#send-imessage-card'));
 const [row]=await f.q('select * from bookish_members where user_id=$1',[cleo]);
 await f.q('delete from bookish_members where user_id=$1',[cleo]);
 await c.click('#send-imessage-card');await c.wait(()=>/not in this club anymore/.test(c.toast()));assert.equal(c.cards.length,0);assert.equal(c.el('#detail').open,false);
 const cols=Object.keys(row);await f.q(`insert into bookish_members(${cols}) values(${cols.map((_,i)=>'$'+(i+1))}) on conflict do nothing`,Object.values(row));
 const two=await mine(),d=await phone(t,cleo);await d.club();await d.click(`[data-seal="${two}"]`);await d.wait(()=>d.el('#send-message-card'));
 await f.rpc(iris,'bookish_finish_book',key);
 await d.click('#send-message-card');await d.says(/finished that read, so this bookmark can’t be sent/);assert.equal(d.shares.length,0);assert.equal(d.el('.sealed-letter'),null);
 await f.rpc(iris,'bookish_set_current_book',key);
});
test('a different edition: every screen says finish, and a friend past that page is told the same',async t=>{
 await log(iris,210);await log(cleo,300);await f.q('delete from bookish_private.tea_post_events');
 const a=await phone(t,iris,{platform:'ios'});await a.club();
 await a.click('#new-take');await a.wait(()=>a.el('#room-take'));a.put('[name=page]','210');a.put('[name=body]',words);a.el('#room-take [name=different]').checked=true;await a.submit('#room-take');
 await a.says(/Your bookmark is saved\. It opens here when you finish the book\./);assert.equal(a.toast(),'Saved. It opens when you finish the book.');
 await a.click('.bookmark-quiet [data-seal]');await a.says(/opens for each friend in your club when they finish the book/);assert.doesNotMatch(a.text(),/page/i);
 await a.click('#send-imessage-card');await a.wait(()=>a.cards.length);const card={...a.cards[0]};assert.deepEqual(card,{kind:'bookmark',id:card.id,from:'Iris',sealed:true},'the rule and the page stay off the card');
 const c=await phone(t,cleo,{platform:'ios'});await c.club();c.state.tap(tapped(card.id));await c.says(/it opens when you finish the book/);silent(c);
 // Open the app again later, once Iris has finished: the preview still knows.
 await f.rpc(iris,'bookish_log_reading',[...key,300,true,false]);
 const b=await phone(t,iris);await b.club();await b.click(`[data-seal="${card.id}"]`);await b.says(/when they finish the book/);
 // The same edition as far as Iris knows, so no page is promised for anybody else.
 const same=await leave();await b.click('#back-club-home');await b.click('[data-room-tab=tea]');await b.click(`[data-seal="${same}"]`);
 await b.says(/once they’re far enough along in the book/);assert.doesNotMatch(b.text(),/reach your page|finish the book/);
});
test('signed out: the link waits through sign-in, then opens for a friend who is there',async t=>{
 await log(iris,210);await log(cleo,300);const id=await leave();
 const c=await phone(t,cleo,{hash:link(id)});await c.wait(()=>c.el('#account-email'));
 assert.match(c.text(),/Sign in to open your bookmark/);assert.equal(c.w.location.hash,'');
 await c.signIn();await c.wait(()=>c.el(`.bookmark-thread [data-take-id="${id}"]`),'opens');
 // The same link again in an open tab.
 const next=await leave();c.w.location.hash=link(next);await c.wait(()=>c.el(`.bookmark-thread [data-take-id="${next}"]`),'opens again');
});
test('a session that ends on the letter comes back to the same letter',async t=>{
 await log(iris,210);await log(cleo,100);const id=await leave();
 const c=await phone(t,cleo,{platform:'android'});await c.club();
 c.state.ended=true;c.state.tap('https://meetbookish.com/app/'+link(id));
 await c.signIn();await c.says(/Iris left you a bookmark/);silent(c,id);
});
test('a card tapped while Bookish asks you to sign in for something else wins',async t=>{
 await log(iris,210);await log(cleo,100);const id=await leave();
 const c=await phone(t,cleo,{platform:'ios'});await c.club();
 c.state.ended=true;await c.click('[data-room-tab=meet]');await c.wait(()=>c.el('#account-email'));
 c.state.tap(tapped(id));await c.signIn();await c.says(/Iris left you a bookmark/);silent(c,id);
});
test('not in the club: no club name, and an invite code leads straight back',async t=>{
 await log(iris,210);const id=await leave();
 const x=await phone(t,wren,{hash:link(id)});await x.signIn();await x.says(/a club you’re not in/);
 silent(x,id);assert.doesNotMatch(x.text(),/Tea readers|Iris/);
 const code=await f.rpc(iris,'bookish_create_invite',[f.club,10,7]);
 await x.click('#redeem-invite');await x.wait(()=>x.el('#account-invite'));x.put('[name=code]',code);await x.submit('#account-invite');
 await x.click('#moment-continue');await x.says(/Iris left you a bookmark/);silent(x,id);
 await f.q('delete from bookish_members where user_id=$1',[wren]);
});
test('walking away from a letter lets it go',async t=>{
 const id=await leave();
 const x=await phone(t,wren,{hash:link(id)});await x.signIn();await x.says(/a club you’re not in/);await x.click('#community-close');
 const code=await f.rpc(iris,'bookish_create_invite',[f.club,10,7]);
 x.el('#redeem-invite').click();await x.wait(()=>x.el('#detail #account-invite'));x.put('[name=code]',code);await x.submit('#account-invite');
 await x.wait(()=>x.el('.bookmark-room')||x.el('#moment-continue'));x.el('#moment-continue')?.click();await x.wait(()=>x.el('.bookmark-room'));
 await new Promise(r=>setTimeout(r,60));assert.equal(x.el('.sealed-page'),null);
 await f.q('delete from bookish_members where user_id=$1',[wren]);
});
test('blocked, hidden, deleted, an old take, and a finished book each say what is true and lead somewhere',async t=>{
 await log(iris,210);await log(mina,300);
 const gone=await leave(),hid=await leave(),blocked=await leave(),old=(await f.post(iris,'An old anonymous take',10)).id;
 await f.rpc(iris,'bookish_bookmark_action',[gone,'delete']);
 await f.rpc(mina,'bookish_bookmark_action',[hid,'hide']);await f.rpc(mina,'bookish_bookmark_action',[blocked,'block']);
 const p=await phone(t,mina,{platform:'ios'});await p.club();
 for(const [id,re] of [[gone,/This bookmark isn’t here/],[old,/This bookmark isn’t here/],[blocked,/You blocked the reader who left it/]]){
  p.state.tap(tapped(id));await p.says(re);silent(p,id);assert.ok(p.el('.sealed-page .bookmark-action'));
 }
 await p.click('.sealed-page .bookmark-action');await p.wait(()=>p.el('.bookmark-room'),'back to bookmarks');
 p.state.tap('bookish://message/take/'+old);await p.wait(()=>/unavailable/.test(p.toast()));assert.doesNotMatch(p.heard.join(''),/old anonymous/);
 await f.q('delete from bookish_private.bookmark_blocks');await f.q('delete from bookish_private.actor_blocks');
 p.state.tap(tapped(hid));await p.says(/You put this one away/);
 const last=await leave();await f.rpc(iris,'bookish_finish_book',key);
 p.state.tap(tapped(last));await p.says(/Your club has turned the page/);silent(p,last);
 await f.rpc(iris,'bookish_set_current_book',key);
});
test('offline keeps the letter, and Try again picks it up',async t=>{
 await log(iris,210);await log(cleo,210);const id=await leave();
 const c=await phone(t,cleo,{platform:'ios'});await c.club();c.state.offline=true;c.state.tap(tapped(id));
 await c.says(/We couldn’t open it yet/);c.state.offline=false;await c.click('#retry-sealed');
 await c.wait(()=>c.el(`.bookmark-thread [data-take-id="${id}"]`),'opens');
});
test('a finished vote shows first, and its button carries on to the bookmark',async t=>{
 const before=await leave();
 await f.rpc(iris,'bookish_open_vote',[f.club,new Date(Date.now()+86400000).toISOString(),['yellowface','circe'],false]);
 const [{id:vote}]=await f.q('select id from bookish_votes limit 1'),[{id:pick}]=await f.q('select id from bookish_vote_options where vote_id=$1 limit 1',[vote]);
 await f.rpc(iris,'bookish_cast_ballot',[vote,pick,'app']);await f.rpc(iris,'bookish_close_vote',[vote]);
 // The winner is the new book. A bookmark on it opens, and one on the last book says why it doesn't.
 key[1]=(await f.rpc(iris,'bookish_club_home',[f.club])).current_book.id;assert.notEqual(key[1],book);
 await log(iris,210);await log(cleo,210);const id=await leave();
 const c=await phone(t,cleo,{hash:link(id)});await c.signIn();await c.wait(()=>c.el('.winner-moment'),'winner');
 await c.click('#moment-continue');await c.wait(()=>c.el(`.bookmark-thread [data-take-id="${id}"]`),'opens');
 c.w.location.hash=link(before);await c.says(/Your club has turned the page/);silent(c,before);
});
