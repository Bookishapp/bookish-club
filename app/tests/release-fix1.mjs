// Regression boundaries: platform visibility, chooser outcomes, and deep-link recovery.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'vite';
import { JSDOM } from 'jsdom';
import { createFixtureAPI, ids } from './fixtures.mjs';
const result=await build({root:new URL('../',import.meta.url).pathname,configFile:false,logLevel:'silent',build:{write:false,minify:false,lib:{entry:new URL('../src/community.ts',import.meta.url).pathname,name:'UI',formats:['iife']}}});
const script=(Array.isArray(result)?result[0]:result).output.find(x=>x.type==='chunk').code;
async function launch(platform='web',role='member'){
 const dom=new JSDOM('<dialog id="detail"></dialog>',{url:'https://localhost/',runScripts:'outside-only'}),w=dom.window,api=createFixtureAPI({role}),shares=[],cards=[],notices=[];
 let shareError=null,failReload=false,tweak=null;
 w.AbortSignal=globalThis.AbortSignal;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const respond=async(url,body,method)=>{if(failReload&&url.endsWith('bookish_my_account'))throw Error('Offline fixture');const data=structuredClone(await api.respond(url,body,method));return tweak?tweak(url,data)??data:data;};
 w.fetch=async(url,o={})=>{const data=await respond(url,o.body?JSON.parse(o.body):{},o.method);return{ok:true,status:200,text:async()=>JSON.stringify(data)};};
 if(platform!=='web'){
  w.CapacitorCustomPlatform={name:platform};
  const store=new Map();
  const methods={Preferences:['get','set','remove'],Share:['share'],CapacitorHttp:['request'],BookishMessages:['share','updateWidgets','clearWidgets']};
  w.Capacitor={PluginHeaders:Object.entries(methods).map(([name,methods])=>({name,methods:methods.map(name=>({name,rtype:'promise'}))})),nativePromise:async(plugin,method,o={})=>{
   if(plugin==='Preferences'){if(method==='get')return{value:store.get(o.key)??null};if(method==='set')store.set(o.key,o.value);else store.delete(o.key);return{};}
   if(plugin==='CapacitorHttp')return{status:200,data:await respond(o.url,o.data||{},o.method)};
   if(plugin==='BookishMessages'&&method==='share')cards.push(o.card);
   if(plugin==='Share'){shares.push(o);if(shareError)throw shareError;}
   return{};
  }};
 }
 w.eval(script+';window.ui=UI.community;');const ui=w.ui;ui.init(()=>{},s=>notices.push(s));
 const el=s=>{const n=w.document.querySelector(s);assert.ok(n,s);return n;},click=async s=>ui.click(el(s)),put=(s,v)=>el(s).value=v,submit=async s=>ui.submit(el(s));
 await ui.join('our-club');put('[name=email]','reader@example.test');await submit('#account-email');put('[name=token]','0123');await submit('#account-code');put('[name=display_name]','Alex');el('[name=adult]').checked=true;el('[name=terms]').checked=true;await submit('#account-terms');
 const b=w.document.createElement('button');b.dataset.home=ids.club;await ui.click(b);
 return{dom,w,ui,el,click,put,submit,shares,cards,notices,setShareError:e=>shareError=e,failReload:()=>failReload=true,setTweak:f=>tweak=f};
}
for(const platform of ['web','android','ios'])for(const role of ['member','host'])test(`Widgets visibility: ${platform} ${role}`,async t=>{
 const x=await launch(platform,role);t.after(()=>x.dom.window.close());
 await x.click('#open-menu');assert.equal(!!x.w.document.querySelector('#widgets'),platform==='ios','Only iOS has a Widgets menu entry');
 await x.click('#account-settings');assert.equal(!!x.w.document.querySelector('#widgets'),platform==='ios'&&role==='member','Only iOS members have the Widgets settings row');
 if(role==='host')assert.ok(x.w.document.querySelector('#club-privacy'),'Hosts retain Club privacy on every platform');
});
for(const platform of ['ios','android'])for(const kind of ['meeting','vote'])test(`${platform} ${kind} card share has relevant public metadata`,async t=>{
 const x=await launch(platform,'host');t.after(()=>x.dom.window.close());
 await x.click(`[data-room-tab=${kind==='meeting'?'meet':'votes'}]`);await x.click(`[data-card-kind=${kind}]`);assert.equal(!!x.w.document.querySelector('#send-imessage-card'),platform==='ios');await x.click('#send-message-card');
 const expected={meeting:['Bookish club night','Open Bookish to RSVP and see the bring list.','Share club night'],vote:['Our next read on Bookish','Open Bookish to choose our next book.','Share a book vote']}[kind];
 assert.deepEqual([x.shares[0].title,x.shares[0].text,x.shares[0].dialogTitle],expected);
 assert.ok(x.shares[0].url.startsWith(`https://meetbookish.com/app/#message=${kind}/`));
 assert.equal(x.cards.length,0);
 if(platform==='ios'){
  await x.click('#send-imessage-card');
  assert.equal(x.cards[0].kind,kind);
  assert.equal(x.shares.length,1);
 }
 assert.ok(!JSON.stringify(x.shares).includes('neighborhood library'),'Private meeting locations stay in Bookish');
});
test('A friend’s bookmark is not yours to send, and an old take link goes nowhere',async t=>{
 const x=await launch('ios','host');t.after(()=>x.dom.window.close());
 await x.click('[data-room-tab=tea]');assert.ok(x.el('.bookmark-note'));
 assert.equal(x.w.document.querySelector('[data-card-kind=take],[data-seal]'),null);
 await x.ui.openMessage('bookish://message/take/70000000-0000-4000-8000-000000000001');
 assert.ok(x.notices.some(s=>/unavailable/i.test(s)));assert.equal(x.shares.length+x.cards.length,0);
});
for(const error of [new Error('Share canceled'),new Error('Sharing failed')])test(`Android chooser outcome: ${error.message}`,async t=>{
 const x=await launch('android','host');t.after(()=>x.dom.window.close());
 await x.click('[data-room-tab=meet]');await x.click('[data-card-kind=meeting]');x.setShareError(error);await x.click('#send-message-card');
 if(error.message==='Share canceled'){assert.equal(x.w.document.querySelector('.feature-error'),null);assert.ok(!x.notices.includes('Card link ready for your group chat.'));}
 else assert.match(x.el('.feature-error').textContent,/Sharing failed/);
});
for(const url of ['bookish://message/meeting/40000000-0000-4000-8000-000000000001','bookish://widget/meeting'])test(`Deep-link reload failure is reported: ${url}`,async t=>{
 const x=await launch();t.after(()=>x.dom.window.close());x.failReload();
 await assert.doesNotReject(x.ui.openMessage(url));assert.ok(x.notices.some(s=>/could not open/i.test(s)),'A reader-facing retry message explains the failed link');
});

const settle=()=>new Promise(resolve=>setTimeout(resolve,20));
test('The Messages vote link opens the Vote tab',async t=>{
 const x=await launch('ios');t.after(()=>x.dom.window.close());
 await x.ui.openMessage('bookish://widget/vote');await settle();
 assert.equal(x.el('[data-room-tab=votes]').getAttribute('aria-pressed'),'true');
});
test('A real card wins over an abandoned Messages panel link',async t=>{
 const x=await launch('ios');t.after(()=>x.dom.window.close());
 const press=id=>x.ui.click(Object.assign(x.w.document.createElement('button'),{id}));
 await press('sign-out');await settle();
 await x.ui.openMessage('bookish://widget/meeting');x.el('#account-email');await press('community-close');
 await x.ui.openMessage('bookish://message/vote/50000000-0000-4000-8000-000000000001');
 x.put('[name=email]','reader@example.test');await x.submit('#account-email');x.put('[name=token]','0123');await x.submit('#account-code');
 await x.click('[data-message-club]');await settle();
 assert.equal(x.el('[data-room-tab=votes]').getAttribute('aria-pressed'),'true');
});
test('A panel link with two clubs asks which one, then goes to the right tab',async t=>{
 const x=await launch('ios');t.after(()=>x.dom.window.close());
 x.setTweak((url,data)=>url.endsWith('bookish_my_clubs')?[...data,{...data[0],id:'20000000-0000-4000-8000-0000000000ff',name:'Second club'}]:data);
 await x.ui.openMessage('bookish://widget/vote');await settle();
 assert.equal(x.w.document.querySelectorAll('[data-message-club]').length,2);
 await x.click('[data-message-club]');await settle();
 assert.equal(x.el('[data-room-tab=votes]').getAttribute('aria-pressed'),'true');
});
test('A panel link loads the club again and shows a new winner before moving on',async t=>{
 const x=await launch('ios');t.after(()=>x.dom.window.close());
 x.setTweak((url,data)=>{if(url.endsWith('bookish_club_home'))data.votes=data.votes.map(v=>({...v,id:'50000000-0000-4000-8000-0000000000fe',status:'closed'}));if(url.endsWith('bookish_club_notices'))throw Error('Notifications are down');return data;});
 await x.ui.openMessage('bookish://widget/meeting');await settle();
 x.el('.winner-moment');await x.click('#moment-continue');await settle();
 assert.equal(x.el('[data-room-tab=meet]').getAttribute('aria-pressed'),'true');
});
test('A club you were removed from does not come back behind Back',async t=>{
 const x=await launch('ios');t.after(()=>x.dom.window.close());
 const name=x.el('#detail-title').textContent;assert.ok(name);
 x.setTweak((url,data)=>url.endsWith('bookish_my_clubs')?[]:data);
 await x.ui.openMessage('bookish://widget/log');await settle();
 const back=x.w.document.querySelector('#community-back,#community-close,.community-back');if(back)await x.ui.click(back);await settle();
 assert.ok(!x.el('#detail').textContent.includes(name),'The old club stays closed');
});
