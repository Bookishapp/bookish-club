// Exercises the shipped bundle without a server or external writes. Native calls
// require the separate iPhone checklist in docs/backend-reference.md.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createFixtureAPI, ids } from './fixtures.mjs';
process.env.TZ='UTC';
const root = new URL('../', import.meta.url);
const html = fs.readFileSync(new URL('dist/index.html',root),'utf8');
const file = html.match(/src="([^"]+\.js)"/)[1];
const script = fs.readFileSync(new URL(`dist/${file.replace(/^\//,'')}`,root),'utf8');
const feeds = Object.fromEntries(['books','community'].map(k=>[k,JSON.parse(fs.readFileSync(new URL(`public/data/${k}.json`,root),'utf8'))]));
feeds.clubs=JSON.parse(fs.readFileSync(new URL('../data/clubs.json',root),'utf8')).map(c=>({...c,visibility:'open',verified:false,city_path:`/book-clubs/${c.city.toLowerCase().replace(/[^a-z0-9]+/g,'-')}-${c.state.toLowerCase()}/`}));
const errors=[],posts=[],calendars=[],downloads=[];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError',e=>errors.push(e.message));
const nativeCalls=[],nativeStore=new Map();
let locationAllowed=true,coarseLocationAllowed=false,notificationAllowed=true;
async function launch(online=true,native=false,verified=false,api=null,hash='',platform='ios',skipWelcome=true,storedBooks=[]) {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div><div id="toast"></div></body></html>',{url:`https://localhost/${hash}`,runScripts:'outside-only',virtualConsole,pretendToBeVisual:true});
  const w=dom.window;
  w.scrollTo=()=>{};
  w.Blob=globalThis.Blob;w.TextEncoder=globalThis.TextEncoder;
  w.URL.createObjectURL=blob=>{calendars.push(blob);return 'blob:calendar-test';};
  w.URL.revokeObjectURL=()=>{};
  w.HTMLAnchorElement.prototype.click=function(){downloads.push({name:this.download,url:this.href});};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;};
  w.AbortSignal=globalThis.AbortSignal;
  w.localStorage.setItem('bookish.selectedBooks',JSON.stringify(storedBooks));
  w.localStorage.setItem('bookish.selectedBooksVersion','1');
  if(!online){w.localStorage.setItem('bookish.saved',JSON.stringify({'secret-old':{id:'secret-old',name:'Old hidden canary',city:'Austin',state:'TX'}}));w.localStorage.setItem('bookish.feed',JSON.stringify({clubs:[{id:'secret-old',name:'Old hidden canary'}]}));}
  const publicClubs=feeds.clubs.map((c,i)=>({...c,verified:verified&&i===0}));
  const remoteValue=url=>String(url).includes('bookish-directory')?{ok:true,clubs:publicClubs}:String(url).includes('bookish-community')?feeds.community:null;
  if(native){
    w.CapacitorCustomPlatform={name:platform};
    w.nativeEvents={};
    const methods={Preferences:['get','set'],Geolocation:['requestPermissions','getCurrentPosition'],Share:['share'],LocalNotifications:['requestPermissions','schedule','getPending','cancel','addListener','removeListener'],App:['addListener','removeListener','getLaunchUrl','minimizeApp'],BookishMap:['present'],CapacitorHttp:['request']};
    w.Capacitor={PluginHeaders:Object.entries(methods).map(([name,methods])=>({name,methods:methods.map(name=>({name,rtype:name==='addListener'?'callback':'promise'}))})),nativeCallback:(plugin,method,options,callback)=>{w.nativeEvents[`${plugin}.${options.eventName}`]=callback;return 'listener';},nativePromise:async(plugin,method,options={})=>{
      nativeCalls.push({plugin,method,options});
      if(plugin==='Preferences'){if(method==='get')return{value:nativeStore.get(options.key)??null};nativeStore.set(options.key,options.value);return{};}
      if(plugin==='Geolocation')return method==='requestPermissions'?{location:locationAllowed?'granted':'denied',coarseLocation:coarseLocationAllowed?'granted':'denied'}:{coords:{latitude:41.88,longitude:-87.63}};
      if(plugin==='LocalNotifications'){if(method==='requestPermissions')return{display:notificationAllowed?'granted':'denied'};if(method==='getPending')return{notifications:[]};return{};}
      if(plugin==='BookishMap')return{cityKey:'Chicago, IL'};
      if(plugin==='CapacitorHttp'){if(api&&String(options.url).includes('supabase.co')){const result=await api.respond(options.url,options.data||{},options.method||'GET');return{status:result?.$status||200,data:result};}return{status:online?200:503,data:remoteValue(options.url)};}
      return{};
    }};
  }
  w.fetch=async(url,options={})=>{
    if(api&&String(url).includes('supabase.co')){const result=await api.respond(String(url),options.body?JSON.parse(options.body):{},options.method||'GET');return{ok:!result?.$status,status:result?.$status||200,json:async()=>result,text:async()=>result===null?'':JSON.stringify(result)};}
    if(options.method==='POST'){posts.push({url,body:JSON.parse(options.body)});return{ok:true,json:async()=>({ok:true,status:'pending',host_notified:true})};}
    const remote=remoteValue(url);
    if(remote){if(!online)throw new Error('offline test');return{ok:true,json:async()=>JSON.parse(JSON.stringify(remote))};}
    const key=String(url).match(/\/data\/(clubs|books|community)\.json/)?.[1];
    return{ok:true,json:async()=>JSON.parse(JSON.stringify(feeds[key]))};
  };
  w.eval(script);
  await until(()=>w.document.querySelector('#welcome-find, #city, .network-state, #account-email'));
  if(skipWelcome&&w.document.querySelector('#welcome-find')){click(w,'#welcome-find');await until(()=>!w.document.querySelector('#welcome-find'));}
  if(online&&skipWelcome)await until(()=>w.document.querySelector('.club-open'));
  return dom;
}
async function until(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw new Error('UI state did not arrive');}
function click(w,selector){const el=w.document.querySelector(selector);assert.ok(el,`control ${selector}`);el.click();}
function input(w,selector,value,event='input'){const el=w.document.querySelector(selector);assert.ok(el,`input ${selector}`);el.value=value;el.dispatchEvent(new w.Event(event,{bubbles:true}));}

// Regression: a guest holding a typed invitation can discover entry before auth.
const typedInviteAPI=createFixtureAPI({role:'member',member:false});
const typedInvite=await launch(true,false,false,typedInviteAPI,'','ios',false),guest=typedInvite.window;
click(guest,'#redeem-invite');
await until(()=>guest.document.querySelector('#account-email'));
input(guest,'#account-email [name=email]','reader@example.test');
const guestSubmit=selector=>guest.document.querySelector(selector).dispatchEvent(new guest.Event('submit',{bubbles:true,cancelable:true}));
guestSubmit('#account-email');await until(()=>guest.document.querySelector('#account-code'));
input(guest,'#account-code [name=token]','0123');guestSubmit('#account-code');await until(()=>guest.document.querySelector('#account-terms'));
input(guest,'#account-terms [name=display_name]','Alex');guest.document.querySelector('[name=adult]').checked=true;guest.document.querySelector('[name=terms]').checked=true;guestSubmit('#account-terms');
await until(()=>guest.document.querySelector('#account-invite'));
assert.ok(guest.document.querySelector('#account-invite [name=code]'),'Guest invite entry survives authentication and opens the typed-code form');
assert.ok(!typedInviteAPI.calls.some(c=>c.url.endsWith('bookish_redeem_invite')),'Guest discovery and authentication never redeem an invitation automatically');
typedInvite.window.close();

const unavailable=await launch(false),u=unavailable.window;
assert.equal(u.document.querySelectorAll('.club-card').length,0);
assert.match(u.document.querySelector('#main').textContent,/directory needs a connection/i);
assert.ok(!u.document.querySelector('#main').textContent.includes('0 clubs'),'Offline failure is not an empty inventory');
assert.ok(u.document.querySelector('#refresh'),'Offline discovery offers retry');
assert.ok(!u.document.body.textContent.includes('Old hidden canary'));
assert.deepEqual(JSON.parse(u.localStorage.getItem('bookish.saved')),[]);
assert.ok(!u.localStorage.getItem('bookish.feed').includes('secret-old'));
click(u,'[data-tab=saved]');assert.equal(u.document.querySelectorAll('.club-card').length,0);unavailable.window.close();
const offline=await launch(),w=offline.window;
assert.ok(w.document.querySelector('#city'),'Near me offers city discovery');
assert.equal(w.document.querySelectorAll('.club-card').length,40);
click(w,'.save');await until(()=>w.document.querySelector('.save[aria-pressed=true]'));
click(w,'[data-tab=saved]');await until(()=>w.document.querySelector('[data-saved-section]'));
assert.equal(w.document.querySelectorAll('.club-card').length,1);
assert.equal(Object.keys(JSON.parse(w.localStorage.getItem('bookish.saved'))).length,1);
click(w,'.club-open');assert.ok(w.document.querySelector('#detail').open);
assert.ok(!w.document.querySelector('#join'));
const maps=w.document.querySelector('#detail a[href^="https://maps.apple.com/"]');assert.ok(maps);
input(w,'#remind input[name=meeting]','2030-01-01T18:00');
w.document.querySelector('#remind').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
await until(()=>w.document.querySelector('#remind .form-message').textContent.includes('Calendar file ready'));
assert.equal(downloads.at(-1).name,'bookish-meeting.ics');
assert.ok((await calendars.at(-1).text()).includes('DTSTART:20300101T180000Z'), 'download uses the selected meeting instant in UTC');
assert.equal(w.document.querySelector('#remind .primary').textContent,'Download calendar reminder');
click(w,'#close-detail');
click(w,'[data-tab=near]');await until(()=>w.document.querySelector('#city'));
input(w,'#city','Chicago, IL','change');await until(()=>w.document.querySelector('#city')?.value==='Chicago, IL');
assert.ok([...w.document.querySelectorAll('.club-open .club-city')].every(p=>p.textContent.includes('Chicago, IL')));
click(w,'[data-view=map]');assert.ok(w.document.querySelector('.map-cluster[data-map-city="Chicago, IL"]'),'Map clusters identify city centers');
click(w,'[data-tab=read]');await until(()=>w.document.querySelector('[data-mood]'));
click(w,'[data-mood=big_fantasy]');click(w,'[data-length=any]');
input(w,'#book-search','fourth');click(w,'[data-book-hit="0"]');await until(()=>w.document.querySelector('[name=loved]')?.value==='fourth-wing');click(w,'#next');
await until(()=>w.document.querySelector('.recommendation-hero'));
assert.ok(w.document.querySelectorAll('.recommendation-hero, .book-shelf li').length>=3,'Recommendations include a hero and cover shelves');
assert.match(w.document.querySelector('.recommendation-hero h2').textContent,/Iron Flame/);
click(w,'[data-book-detail]');assert.ok(w.document.querySelector('#detail[data-book-detail]'));assert.ok(w.document.querySelector('#detail a[href^="https://openlibrary.org/works/"]'));click(w,'#close-book-detail');
click(w,'[data-book-save]');await until(()=>w.document.querySelector('[data-book-save][aria-pressed=true]'));
click(w,'[data-tab=saved]');await until(()=>w.document.querySelector('[data-saved-section]'));
click(w,'[data-saved-section=books]');assert.equal(w.document.querySelectorAll('.book-card').length,1);
assert.deepEqual([...w.document.querySelectorAll('.tabs button')].map(b=>b.dataset.tab),['club','near','read','saved','me']);
click(w,'[data-tab=me]');assert.ok(w.document.querySelector('#sign-in'),'Me offers email account entry');assert.ok(w.document.querySelector('a[href="https://meetbookish.com/privacy/"]'));
assert.ok(w.document.querySelector('a[href="https://meetbookish.com/terms/"]'));
assert.ok(w.document.querySelector('#refresh'));
click(w,'#open-resources');assert.equal(w.document.querySelector('h1').textContent,'Resources');
assert.equal(w.document.querySelector('.tabs [aria-current]').dataset.tab,'me');
for(const suffix of ['','hosting-tips/','pairings/','printables/'])assert.ok(w.document.querySelector(`a[href="https://meetbookish.com/resources/${suffix}"]`));
assert.ok(!w.document.querySelector('.tabs [data-tab=resources]'));
click(w,'#back-to-me');assert.ok(w.document.querySelector('#open-resources'));
assert.equal(w.document.activeElement.id,'main');
click(w,'#open-resources');click(w,'[data-tab=near]');click(w,'[data-tab=me]');
assert.ok(w.document.querySelector('#open-resources'),'Returning to Me opens its home');
click(w,'#refresh');await until(()=>!w.document.querySelector('#refresh').disabled);
assert.ok(w.document.querySelector('a[href="https://meetbookish.com/about/"]'));
await new Promise(r=>setTimeout(r,40));offline.window.close();

const privateSelection={id:'OL555666W',t:'Private selected title',a:'Author',p:null,ol:'OL555666W',c:null,m:[]};
const api=createFixtureAPI(), online=await launch(true,false,false,api,'','ios',true,[privateSelection]),v=online.window;
click(v,'.save');await until(()=>v.document.querySelector('.save[aria-pressed=true]'));click(v,'.verified .club-open');assert.ok(v.document.querySelector('#account-join-club'));
click(v,'#account-join-club');await until(()=>v.document.querySelector('#account-email'));
assert.ok(!v.document.querySelector('[data-provider]'),'Email-only sign-in has no social provider');
input(v,'#account-email [name=email]','reviewer@example.test');
const submit=(window,selector)=>window.document.querySelector(selector).dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
submit(v,'#account-email');await until(()=>v.document.querySelector('#account-code'));
const codeInput=v.document.querySelector('#account-code [name=token]');
assert.equal(codeInput.enterKeyHint,'done');
assert.equal(codeInput.inputMode,'numeric');assert.equal(codeInput.autocomplete,'one-time-code');
assert.equal(codeInput.minLength,4);assert.equal(codeInput.hasAttribute('maxlength'),false);
for(const code of ['123','12345','123456','12a4']){codeInput.value=code;assert.equal(codeInput.checkValidity(),false,code);}
codeInput.value='0123';assert.equal(codeInput.checkValidity(),true);
input(v,'#account-code [name=token]','0123');submit(v,'#account-code');await until(()=>v.document.querySelector('#account-terms'));
input(v,'#account-terms [name=display_name]','Alex');v.document.querySelector('[name=adult]').checked=true;v.document.querySelector('[name=terms]').checked=true;submit(v,'#account-terms');
await until(()=>v.document.querySelector('#account-join'));
input(v,'#account-join [name=note]','I would love to discuss a good mystery.');api.failNext('bookish-account-join');submit(v,'#account-join');await until(()=>v.document.querySelector('#account-email'));
submit(v,'#account-email');await until(()=>v.document.querySelector('#account-code'));input(v,'#account-code [name=token]','0123');submit(v,'#account-code');await until(()=>v.document.querySelector('#account-join'));
assert.equal(v.document.querySelector('#account-join [name=note]').value,'I would love to discuss a good mystery.','Join target and note survive reauthentication');
assert.equal(api.calls.filter(c=>c.url.endsWith('bookish-account-join')).length,1,'Reauthentication never resubmits a join automatically');
submit(v,'#account-join');await until(()=>v.document.querySelector('[data-community=pending] .request-sent')?.textContent.includes('Fingers crossed.'));
assert.ok(!v.document.querySelector('#account-join'),'Successful pending join cannot resubmit');
click(v,'#browse-clubs');await until(()=>!v.document.querySelector('#detail').open);assert.ok(v.document.querySelector('#city'),'Sent-request secondary returns to discovery');click(v,'[data-tab=me]');await until(()=>v.document.querySelector('[data-home]'));
click(v,'[data-home]');await until(()=>v.document.querySelector('[data-community=approved] #moment-continue'));click(v,'#moment-continue');await until(()=>v.document.querySelector('.room-tabs'));
assert.match(v.document.querySelector('#detail').textContent,/The Midnight Library/);
click(v,'[data-room-tab=home]');await until(()=>v.document.querySelector('.reading-book'));
click(v,'[data-room-tab=meet]');await until(()=>v.document.querySelector('.meeting-card'));
assert.match(v.document.querySelector('#detail').textContent,/neighborhood library/);
click(v,'[data-room-tab=votes]');await until(()=>v.document.querySelector('[data-ballot]'));
click(v,'[data-ballot]');await until(()=>v.document.querySelector('[data-ballot][aria-pressed=true]'));
assert.match(v.document.querySelector('#detail').textContent,/Votes are anonymous/);
assert.ok(v.document.querySelector('[data-winner]'),'Hosts can settle a tie with a leading book');
assert.ok(!api.calls.some(c=>c.url.includes('bookish_vote_ballots')),'Never requests ballot identities');
click(v,'[data-room-tab=manage]');await until(()=>v.document.querySelector('[data-decide]'));
click(v,'[data-approve=true]');await until(()=>!v.document.querySelector('[data-decide]'));
click(v,'#rotate-invite');await until(()=>v.document.querySelector('#invite-code'));
assert.equal(v.document.querySelector('.invite-code').textContent,'READTOGETHER');
click(v,'[data-room-tab=members]');await until(()=>v.document.querySelector('[data-kind=member]'));
click(v,'[data-kind=member]');await until(()=>v.document.querySelector('#account-report'));
input(v,'#account-report [name=action]','block','change');submit(v,'#account-report');await until(()=>!v.document.querySelector('#detail').open);
assert.ok(api.calls.some(c=>c.body.p_action==='block'&&c.body.p_kind==='member'));
click(v,'[data-tab=saved]');assert.equal(v.document.querySelectorAll('.club-card').length,1);
click(v,'.club-open');click(v,'[data-kind=club]');await until(()=>v.document.querySelector('#account-report'));
input(v,'#account-report [name=action]','block','change');submit(v,'#account-report');await until(()=>v.document.querySelector('#toast').textContent.includes('Thank you'));
assert.equal(v.document.querySelectorAll('.club-card').length,0,'Blocked clubs cannot reappear in Saved, including legacy directory refs');
assert.ok(api.calls.some(c=>c.body.p_kind==='club'&&c.body.p_id===ids.club),'Safety uses the club UUID, not its public directory ref');
click(v,'[data-tab=me]');
click(v,'#account-settings');await until(()=>v.document.querySelector('#delete-account'));
click(v,'#delete-account');await until(()=>v.document.querySelector('#account-delete'));
input(v,'#account-delete [name=confirm]','DELETE');submit(v,'#account-delete');await until(()=>v.document.querySelector('#sign-in'));
assert.deepEqual(JSON.parse(v.localStorage.getItem('bookish.selectedBooks')),[],'Account deletion purges persisted outside metadata');
assert.ok(api.calls.some(c=>c.url.endsWith('/bookish-delete-account')));
assert.ok(![...Object.keys(v.localStorage)].some(key=>/token|session/.test(key)),'Auth tokens never enter persistent local storage');
await new Promise(r=>setTimeout(r,40));online.window.close();

const inviteAPI=createFixtureAPI({role:'member',member:false}),invited=await launch(true,false,false,inviteAPI,'#invite=READTOGETHER'),i=invited.window;
await until(()=>i.document.querySelector('#account-email'));
assert.equal(i.location.hash,'','Invite codes leave the address bar after opening');
input(i,'#account-email [name=email]','reader@example.test');submit(i,'#account-email');await until(()=>i.document.querySelector('#account-code'));
input(i,'#account-code [name=token]','0123');submit(i,'#account-code');await until(()=>i.document.querySelector('#account-terms'));
input(i,'#account-terms [name=display_name]','Alex');i.document.querySelector('[name=adult]').checked=true;i.document.querySelector('[name=terms]').checked=true;submit(i,'#account-terms');
await until(()=>i.document.querySelector('#account-invite'));
assert.equal(i.document.querySelector('#account-invite [name=code]').value,'READTOGETHER');
assert.ok(!inviteAPI.calls.some(c=>c.url.endsWith('bookish_redeem_invite')),'Opening an invitation never consumes it');
submit(i,'#account-invite');await until(()=>i.document.querySelector('[data-community=approved] #moment-continue'));click(i,'#moment-continue');await until(()=>i.document.querySelector('.room-tabs'));
assert.ok(inviteAPI.calls.some(c=>c.body.p_code==='READTOGETHER'));
await new Promise(r=>setTimeout(r,40));invited.window.close();
const passwordAPI=createFixtureAPI({counts:[0,0]}),passwordDom=await launch(true,false,false,passwordAPI),p=passwordDom.window;
click(p,'[data-tab=me]');click(p,'#sign-in');await until(()=>p.document.querySelector('#use-password'));click(p,'#use-password');await until(()=>p.document.querySelector('#account-password'));
input(p,'#account-password [name=email]','reviewer@example.test');input(p,'#account-password [name=password]','  private password  ');submit(p,'#account-password');await until(()=>p.document.querySelector('#account-terms'));
assert.equal(passwordAPI.calls.find(c=>c.body.action==='password').body.password,'  private password  ','Passwords preserve intentional spaces');
input(p,'#account-terms [name=display_name]','Alex');p.document.querySelector('[name=adult]').checked=true;p.document.querySelector('[name=terms]').checked=true;submit(p,'#account-terms');await until(()=>!p.document.querySelector('#detail').open);
click(p,'#create-club');await until(()=>p.document.querySelector('#account-create'));
input(p,'#account-create [name=name]','The Saturday Chapter');input(p,'#account-create [name=city]','Chicago');input(p,'#account-create [name=state]','IL');input(p,'#account-create [name=visibility]','hidden','change');submit(p,'#account-create');await until(()=>p.document.querySelector('[data-community=started] #moment-continue'));click(p,'#moment-continue');await until(()=>p.document.querySelector('.room-tabs'));
assert.equal(p.document.querySelector('#detail-title').textContent,'The Saturday Chapter');
click(p,'[data-room-tab=manage]');await until(()=>p.document.querySelector('#room-visibility'));
assert.ok(p.document.querySelector('#room-city'),'Host can correct club city before publishing');
input(p,'#room-city [name=city]','Madison');input(p,'#room-city [name=state]','WI');const oldCityForm=p.document.querySelector('#room-city');submit(p,'#room-city');await until(()=>!oldCityForm.isConnected&&p.document.querySelector('#room-city [name=city]')?.value==='Madison');
assert.ok(passwordAPI.calls.some(c=>c.url.endsWith('bookish_set_club_city')&&c.body.p_city==='Madison'));
input(p,'#room-visibility [name=visibility]','open','change');const oldVisibility=p.document.querySelector('#room-visibility');submit(p,'#room-visibility');await until(()=>!oldVisibility.isConnected);
input(p,'#room-book [name=book]','yellowface','change');submit(p,'#room-book');await until(()=>p.document.querySelector('.reading-book h2')?.textContent==='Yellowface');
click(p,'[data-room-tab=manage]');await until(()=>p.document.querySelector('#new-meeting'));click(p,'#new-meeting');await until(()=>p.document.querySelector('#room-meeting'));input(p,'#room-meeting [name=title]','Our Saturday chapter');input(p,'#room-meeting [name=starts]','2030-01-01T18:00');input(p,'#room-meeting [name=location]','The neighborhood library');passwordAPI.failNext('bookish_schedule_meeting');submit(p,'#room-meeting');await until(()=>p.document.querySelector('#account-password'));click(p,'#use-email');submit(p,'#account-email');await until(()=>p.document.querySelector('#account-code'));input(p,'#account-code [name=token]','0123');submit(p,'#account-code');await until(()=>p.document.querySelector('#room-meeting'));
assert.equal(p.document.querySelector('#room-meeting [name=title]').value,'Our Saturday chapter','Meeting draft and host desk survive reauthentication');
assert.equal(passwordAPI.calls.filter(c=>c.url.endsWith('bookish_schedule_meeting')).length,1,'Reauthentication never schedules a meeting automatically');submit(p,'#room-meeting');await until(()=>p.document.querySelector('#detail').textContent.includes('Our Saturday chapter'));
click(p,'[data-room-tab=votes]');await until(()=>p.document.querySelector('[data-ballot]'));assert.equal(p.document.querySelectorAll('[data-winner]').length,2,'All-zero votes expose both host winner choices');click(p,'[data-winner]');await until(()=>p.document.querySelector('[data-community=winner] #moment-continue'));click(p,'#moment-continue');await until(()=>!p.document.querySelector('[data-ballot]'));
assert.ok(passwordAPI.calls.some(c=>c.url.endsWith('bookish_close_vote')&&c.body.p_winner===ids.one));
await new Promise(r=>setTimeout(r,40));passwordDom.window.close();
const noMailAPI=createFixtureAPI();
const originalRespond=noMailAPI.respond;
noMailAPI.respond=async(url,body,method)=>url.endsWith('/bookish-auth')&&body.action==='start'?{$status:503,ok:false,message:'Email codes are not available right now. Try again soon.'}:originalRespond(url,body,method);
const noMail=await launch(true,false,false,noMailAPI),m=noMail.window;
click(m,'[data-tab=me]');click(m,'#sign-in');await until(()=>m.document.querySelector('#account-email'));
input(m,'#account-email [name=email]','reader@example.test');submit(m,'#account-email');
await until(()=>m.document.querySelector('#account-email .form-message').textContent);
assert.equal(m.document.querySelector('#account-email .form-message').textContent,'Email codes are not available right now. Try again soon.');
assert.ok(!m.document.querySelector('#account-code'));noMail.window.close();
for(const action of ['start','verify','password']){
 const limitedAPI=createFixtureAPI(),respond=limitedAPI.respond;
 limitedAPI.respond=async(url,body,method)=>url.endsWith('/bookish-auth')&&body.action===action?{$status:429,ok:false,message:'Please wait a little before trying again.'}:respond(url,body,method);
 const limited=await launch(true,false,false,limitedAPI),l=limited.window;
 click(l,'[data-tab=me]');click(l,'#sign-in');await until(()=>l.document.querySelector('#account-email'));
 let selector='#account-email';
 if(action==='password'){
  click(l,'#use-password');selector='#account-password';
  input(l,`${selector} [name=email]`,'reader@example.test');input(l,`${selector} [name=password]`,'private-password');
 }else{
  input(l,'#account-email [name=email]','reader@example.test');
  if(action==='verify'){submit(l,'#account-email');await until(()=>l.document.querySelector('#account-code'));selector='#account-code';input(l,`${selector} [name=token]`,'0123');}
 }
 submit(l,selector);await until(()=>l.document.querySelector(`${selector} .form-message`).textContent);
 assert.equal(l.document.querySelector(`${selector} .form-message`).textContent,'A few too many tries. Let this settle, then request a fresh code.',`${action} displays calm 429 copy`);
 assert.ok(!l.document.querySelector('#account-terms'));limited.window.close();
}
const native=await launch(true,true),n=native.window;
locationAllowed=false;click(n,'#locate');await until(()=>n.document.querySelector('#toast').textContent.includes('Pick a city'));
assert.ok(n.document.querySelector('#city'));
locationAllowed=true;click(n,'#locate');await until(()=>n.document.querySelector('#toast').textContent.includes('location is ready'));
assert.ok(nativeCalls.some(c=>c.plugin==='Geolocation'&&c.method==='getCurrentPosition'));
assert.ok(![...nativeStore.keys()].some(k=>/location|position/.test(k)));
click(n,'[data-view=map]');await until(()=>n.document.querySelector('#city')?.value==='Chicago, IL');
assert.ok(nativeCalls.find(c=>c.plugin==='BookishMap').options.cities.every(c=>Number.isFinite(c.lat)&&c.count>0));
click(n,'.club-open');click(n,'#share');await until(()=>nativeCalls.some(c=>c.plugin==='Share'));
assert.match(nativeCalls.find(c=>c.plugin==='Share').options.url,/meetbookish\.com\/book-clubs\/chicago-il\/#/);
input(n,'#remind input[name=meeting]','2030-01-01T18:00');
notificationAllowed=false;n.document.querySelector('#remind').dispatchEvent(new n.Event('submit',{bubbles:true,cancelable:true}));
await until(()=>n.document.querySelector('#prime-enable'));assert.ok(!nativeCalls.some(c=>c.plugin==='LocalNotifications'&&c.method==='requestPermissions'),'Native permission waits for the presentation choice');
click(n,'#prime-later');await until(()=>!n.document.querySelector('#remind button[type=submit]').disabled);
assert.ok(!nativeCalls.some(c=>c.plugin==='LocalNotifications'&&['requestPermissions','schedule'].includes(c.method)),'Maybe later never requests permission or schedules a notification');
assert.equal(n.document.querySelector('#notification-prime-dialog').open,false,'Maybe later closes the prime and keeps the reminder draft editable');
assert.equal(n.document.querySelector('#remind [name=meeting]').value,'2030-01-01T18:00','Declining the prime preserves the chosen meeting');
n.document.querySelector('#remind').dispatchEvent(new n.Event('submit',{bubbles:true,cancelable:true}));await until(()=>n.document.querySelector('#notification-prime-dialog').open);click(n,'#prime-enable');
await until(()=>n.document.querySelector('#remind .form-message').textContent.includes('Settings'));
assert.ok(!nativeCalls.some(c=>c.plugin==='LocalNotifications'&&c.method==='schedule'));
notificationAllowed=true;n.document.querySelector('#remind').dispatchEvent(new n.Event('submit',{bubbles:true,cancelable:true}));
await until(()=>nativeStore.has('bookish.reminders'));
const scheduled=nativeCalls.find(c=>c.plugin==='LocalNotifications'&&c.method==='schedule').options.notifications[0];
assert.ok(scheduled.id>0);assert.ok(scheduled.schedule.at instanceof n.Date,'Native reminder schedule.at must be a Date, not an ISO string.');assert.ok(scheduled.extra.clubId);
assert.equal(scheduled.schedule.at.getTime(),new Date('2030-01-01T18:00').getTime()-3600000);
await until(()=>n.document.querySelector('[data-cancel]'));click(n,'[data-cancel]');
await until(()=>JSON.parse(nativeStore.get('bookish.reminders'))&&Object.keys(JSON.parse(nativeStore.get('bookish.reminders'))).length===0);
assert.ok(nativeCalls.some(c=>c.plugin==='LocalNotifications'&&c.method==='cancel'&&c.options.notifications[0].id===scheduled.id));
native.window.close();
assert.deepEqual(errors,[]);
console.log('UI smoke passed: fail-closed offline discovery; guest clubs, city map, saves, book recommendations, Resources, and calendar download; email OTP, terms and age gate, private join, member-only club home, anonymous voting, zero-ballot host winner selection, approvals, club creation/city correction/visibility/book/meeting editing, member and Saved-club blocking, 401 join-note and meeting-draft recovery, typed account deletion, guest typed invite and invite hash intent through signup, and approval, creation, and winner continuation; mocked native prime decline and permission recovery, MapKit, sharing, and notifications. All account writes used local fixtures.');
// Android must never invoke the iOS-only map plugin, and Back must navigate the UI.
const android=await launch(true,true,false,null,'','android'),a=android.window;
locationAllowed=false;coarseLocationAllowed=true;
click(a,'#locate');await until(()=>a.document.querySelector('#toast.visible'));
assert.equal(a.document.querySelector('#city').value,'','Approximate Android location can sort nearby cities');
assert.match(a.document.querySelector('#city option').textContent,/Closest cities/);
locationAllowed=true;coarseLocationAllowed=false;
click(a,'[data-view=map]');
assert.ok(!a.document.querySelector('#native-map'),'Android uses the shared city map');
assert.ok(a.document.querySelector('.city-map'));
await until(()=>a.nativeEvents['App.backButton']);
click(a,'[data-map-city]');
click(a,'.club-open');
assert.ok(a.document.querySelector('#detail').open);
assert.ok(a.document.querySelector('#detail a[href^="https://www.google.com/maps/search/"]'),'Android opens city centers in Google Maps');
click(a,'#notification-prime');assert.ok(a.document.querySelector('#notification-prime-dialog').open);
a.nativeEvents['App.backButton']({canGoBack:false});
assert.ok(!a.document.querySelector('#notification-prime-dialog').open,'Android Back dismisses the top reminder dialog');
assert.ok(a.document.querySelector('#detail').open,'Back preserves the underlying club details');
a.nativeEvents['App.backButton']({canGoBack:false});
await until(()=>!a.document.querySelector('#detail').open);
click(a,'[data-tab=me]');click(a,'#open-resources');
a.nativeEvents['App.backButton']({canGoBack:false});
await until(()=>a.document.querySelector('#open-resources'));
a.nativeEvents['App.backButton']({canGoBack:false});
await until(()=>a.document.querySelector('#city'));
// A link supersedes an existing auth dialog, and survives the native resume refresh.
click(a,'[data-tab=me]');click(a,'#sign-in');
const linkClub=feeds.clubs.find(c=>c.city==='Chicago');
a.nativeEvents['App.appUrlOpen']({url:`https://meetbookish.com/book-clubs/chicago-il/#${encodeURIComponent(linkClub.id)}`});
await until(()=>a.document.querySelector('#detail-title')?.textContent===linkClub.name);
a.nativeEvents['App.resume']();
await until(()=>a.document.querySelector('#detail-title')?.textContent===linkClub.name);
a.document.dispatchEvent(new a.Event('visibilitychange'));
a.nativeEvents['App.appUrlOpen']({url:`https://meetbookish.com/book-clubs/chicago-il/#${encodeURIComponent(linkClub.id)}`});
await until(()=>a.document.querySelector('#detail-title')?.textContent===linkClub.name);
android.window.close();

const warmInviteAPI=createFixtureAPI(),inviteAndroid=await launch(true,true,false,warmInviteAPI,'','android'),ia=inviteAndroid.window;
await until(()=>ia.nativeEvents['App.appUrlOpen']);
click(ia,'.verified .club-open');click(ia,'#account-join-club');
await until(()=>ia.document.querySelector('#account-email'));
ia.nativeEvents['App.appUrlOpen']({url:'https://meetbookish.com/app/#invite=NEWCODE1'});
input(ia,'#account-email [name=email]','reviewer@example.test');submit(ia,'#account-email');
await until(()=>ia.document.querySelector('#account-code'));
input(ia,'#account-code [name=token]','0123');submit(ia,'#account-code');
await until(()=>ia.document.querySelector('#account-terms'));
input(ia,'#account-terms [name=display_name]','Alex');ia.document.querySelector('[name=adult]').checked=true;ia.document.querySelector('[name=terms]').checked=true;submit(ia,'#account-terms');
await until(()=>ia.document.querySelector('#account-invite'));
assert.equal(ia.document.querySelector('#account-invite [name=code]').value,'NEWCODE1');
input(ia,'#account-invite [name=code]','READTOGETHER');submit(ia,'#account-invite');
await until(()=>ia.document.querySelector('#moment-continue'));click(ia,'#moment-continue');
click(ia,'[data-room-tab=meet]');await until(()=>ia.document.querySelector('[data-card-kind=meeting]'));
click(ia,'[data-card-kind=meeting]');await until(()=>ia.document.querySelector('#send-message-card'));
assert.equal(ia.document.querySelector('#send-message-card').textContent.trim(),'Share card link','Android uses its native share sheet, without the iOS Messages bridge');
const shareBefore=nativeCalls.filter(c=>c.plugin==='Share').length;
click(ia,'#send-message-card');await until(()=>nativeCalls.filter(c=>c.plugin==='Share').length>shareBefore);
assert.match(nativeCalls.filter(c=>c.plugin==='Share').at(-1).options.url,/https:\/\/meetbookish.com\/app\/#message=meeting\//);
inviteAndroid.window.close();

console.log('Android smoke passed: shared map, Back navigation, warm club links across refresh, auth-dialog replacement, and incoming invite intent.');

const anyBook=await launch(),ab=anyBook.window;
const originalBookFetch=ab.fetch;
ab.fetch=async(url,options)=>String(url).startsWith('https://openlibrary.org/search.json?')?{ok:true,json:async()=>({docs:[{key:'/works/OL23166W',title:'East of Eden',author_name:['John Steinbeck'],number_of_pages_median:611,first_publish_year:1952,cover_i:11386937}]})}:originalBookFetch(url,options);
click(ab,'[data-tab=read]');input(ab,'#book-search','east of eden');
await until(()=>ab.document.querySelector('[data-book-results]')?.textContent.includes('John Steinbeck'));
click(ab,'[data-book-hit="0"]');await until(()=>ab.document.querySelector('[name=loved]')?.value==='OL23166W');
assert.match(ab.document.querySelector('.loved-covers').textContent||ab.document.querySelector('.loved-covers').innerHTML,/East of Eden/);
assert.equal(JSON.parse(ab.localStorage.getItem('bookish.selectedBooks'))[0].t,'East of Eden');
ab.fetch=async(url,options)=>String(url).startsWith('https://openlibrary.org/search.json?')?Promise.reject(Error('offline')):originalBookFetch(url,options);
input(ab,'#book-search','fourth');assert.match(ab.document.querySelector('[data-book-results]').textContent,/Fourth Wing/);
await new Promise(resolve=>setTimeout(resolve,350));assert.match(ab.document.querySelector('[data-book-results]').textContent,/Fourth Wing/);
click(ab,'[data-book-add]');assert.match(ab.document.querySelector('[data-book-error]').textContent,/title and an author/);
input(ab,'[data-book-title]','A Local Story');input(ab,'[data-book-author]','Our Author');click(ab,'[data-book-add]');
await until(()=>ab.document.querySelector('[name=loved]')?.value.startsWith('manual-'));
const selected=JSON.parse(ab.localStorage.getItem('bookish.selectedBooks'));
assert.equal(selected.length,2);click(ab,'#next');await until(()=>ab.document.querySelector('.recommendation-hero'));
assert.doesNotMatch(ab.document.querySelector('#main').textContent,/East of Eden|A Local Story/,'Read next never ranks the selected outside books');
anyBook.window.close();
const restoredBook=await launch(true,false,false,null,'','ios',true,selected),rb=restoredBook.window;
click(rb,'[data-tab=read]');
assert.ok([...rb.document.querySelector('[name=loved]').options].some(o=>o.textContent==='East of Eden · John Steinbeck'));
assert.ok([...rb.document.querySelector('[name=loved]').options].some(o=>o.textContent==='A Local Story · Our Author'));
restoredBook.window.close();
console.log('Any-book smoke passed: live East of Eden search, offline curated results, manual entry, recommendations, and restored metadata.');

// Native book searches use the same abortable fetch as the web picker.
nativeStore.delete('bookish.selectedBooks');
const googleNative=await launch(true,true),gn=googleNative.window,searchRequests=[];
const previousNativeFetch=gn.fetch;
gn.fetch=(url,options={})=>{
 if(!/openlibrary\.org\/search.json|googleapis\.com\/books\/v1\/volumes/.test(String(url)))return previousNativeFetch(url,options);
 return new Promise(resolve=>searchRequests.push({url:String(url),signal:options.signal,resolve}));
};
click(gn,'[data-tab=read]');input(gn,'#book-search','e');assert.match(gn.document.querySelector('[data-book-results]').textContent,/Rebecca Yarros/);
input(gn,'#book-search','east of eden');await until(()=>searchRequests.length===2);
searchRequests.find(r=>r.url.includes('googleapis')).resolve({ok:true,json:async()=>({items:[{id:'eden',volumeInfo:{title:'East of Eden',authors:['John Steinbeck'],publishedDate:'1952',pageCount:611,imageLinks:{thumbnail:'http://books.google.com/books/content?id=eden'}}}]})});
await until(()=>gn.document.querySelector('[data-book-results]')?.textContent.includes('John Steinbeck · 1952'));
assert.match(gn.document.querySelector('[data-book-results] img').src,/^https:\/\/books.google.com/);
click(gn,'[data-book-hit="0"]');await until(()=>gn.document.querySelector('[name=loved]')?.value.startsWith('manual-'));
assert.ok(searchRequests.every(r=>r.signal.aborted),'Selecting the first provider result aborts the slower request');
const googleSaved=JSON.parse(nativeStore.get('bookish.selectedBooks'));assert.equal(googleSaved[0].t,'East of Eden');assert.equal(googleSaved[0].year,1952);assert.equal(googleSaved[0].cover,'https://books.google.com/books/content?id=eden');
searchRequests.find(r=>r.url.includes('openlibrary')).resolve({ok:true,json:async()=>({docs:[]})});
googleNative.window.close();
console.log('Native search smoke passed: single-keystroke curated rows, Google-first metadata, lazy covers, cancellation, and saved selection.');
