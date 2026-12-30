// Composition changes must preserve real forms, payloads, and role boundaries.
import assert from 'node:assert/strict';
import { build } from 'vite';
import { JSDOM } from 'jsdom';
import { createFixtureAPI, fixtureClub, ids } from './fixtures.mjs';
const result=await build({root:new URL('../',import.meta.url).pathname,configFile:false,logLevel:'silent',plugins:[{name:'community-test-entry',resolveId(id){if(id.endsWith('virtual:community-test'))return '\0community-test';},load(id){if(id==='\0community-test')return `export {community} from ${JSON.stringify(new URL('../src/community.ts',import.meta.url).pathname)};export {data} from ${JSON.stringify(new URL('../src/data.ts',import.meta.url).pathname)};`;}}],build:{write:false,minify:false,lib:{entry:'virtual:community-test',name:'BookishCommunity',formats:['iife']}}});
const script=(Array.isArray(result)?result[0]:result).output.find(f=>f.type==='chunk').code;
for(const storageState of ['corrupt','unavailable']){
 const isolated=new JSDOM('<dialog id="detail"></dialog>',{url:'https://localhost/',runScripts:'outside-only'});
 if(storageState==='corrupt'){isolated.window.localStorage.setItem('bookish-pending-clubs','[');isolated.window.localStorage.setItem('bookish-pending-clubs:'+ids.reader,'[');}
 else Object.defineProperty(isolated.window,'localStorage',{get(){throw Error('Storage denied');}});
 assert.doesNotThrow(()=>isolated.window.eval(script),`${storageState} device storage must not stop Bookish from loading`);
 isolated.window.close();
}
const api=createFixtureAPI({member:false,counts:[2,2]});let storedWinner=null;
const dom=new JSDOM('<dialog id="detail"></dialog>',{url:'https://localhost/',runScripts:'outside-only'});
const w=dom.window;w.localStorage.setItem('bookish-pending-clubs:'+ids.reader,'{broken');w.localStorage.setItem('bookish-pending-clubs:another-reader',JSON.stringify([ids.club]));w.AbortSignal=globalThis.AbortSignal;w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};
w.fetch=async(url,options={})=>{const data=await api.respond(url,options.body?JSON.parse(options.body):{},options.method);if(url.endsWith('bookish_club_home')&&storedWinner){data.votes[0].winner_option=storedWinner;data.current_book={id:'the-midnight-library',title:'The Midnight Library',authors:['Matt Haig']};}return{ok:true,status:200,json:async()=>data,text:async()=>JSON.stringify(data)};};
w.eval(script+';window.ui=BookishCommunity.community;BookishCommunity.data.books=[{id:"yellowface",t:"Yellowface",a:"R.F. Kuang"},{id:"the-midnight-library",t:"The Midnight Library",a:"Matt Haig"}]');const ui=w.ui;ui.init(()=>{},()=>{});
const select=s=>{const el=w.document.querySelector(s);assert.ok(el,s);return el;};
const click=async s=>ui.click(select(s));
// The Bookmarks screen keeps the host desk under its menu.
const hostDesk=async()=>{if(!w.document.querySelector('[data-room-tab=manage]'))await click('#open-menu');await click('[data-room-tab=manage]');};
const input=(s,v)=>{select(s).value=v;};const submit=async s=>ui.submit(select(s));
assert.match(ui.accountView(),/id="redeem-invite"/,'Guests can enter a typed invitation from their account');
w.document.body.insertAdjacentHTML('beforeend',ui.accountView());await click('#redeem-invite');
input('[name=email]','reader@example.test');await submit('#account-email');input('[name=token]','0123');await submit('#account-code');input('[name=display_name]','Alex');select('[name=adult]').checked=true;select('[name=terms]').checked=true;await submit('#account-terms');
assert.ok(select('#account-invite'));input('[name=code]','READTOGETHER');await submit('#account-invite');
assert.equal(select('#detail').dataset.community,'approved');await click('#moment-continue');assert.ok(select('.room-tabs'));
await hostDesk();await click('#new-meeting');assert.equal(select('#detail').dataset.community,'meeting');assert.equal(select('.calendar-grid').querySelectorAll('[data-calendar-date]').length>27,true);
await click('[data-calendar-date]');await click('[data-meeting-time="19:30"]');assert.match(select('[name=starts]').value,/T19:30$/);
input('[name=title]','Meet over a chapter');input('[name=location]','Library');await submit('#room-meeting');assert.ok(api.calls.some(c=>c.url.endsWith('bookish_schedule_meeting')&&c.body.p_title==='Meet over a chapter'));
const btn=w.document.createElement('button');btn.id='account-settings';await ui.click(btn);assert.ok(select('#edit-profile'));assert.equal(w.document.querySelector('#account-profile'),null);await click('#edit-profile');assert.ok(select('#account-profile'));
await click('#back-settings');await click('#blocked-members');assert.equal(select('#detail').dataset.community,'blocked');
const home=w.document.createElement('button');home.dataset.home=ids.club;await ui.click(home);await click('[data-room-tab=votes]');storedWinner=ids.two;await click(`[data-winner="${ids.two}"]`);assert.match(select('.winner-moment h1').textContent,/Yellowface/,'A persisted tie winner wins over the later current book');assert.equal(select('#detail').dataset.community,'winner');await click('#moment-continue');await ui.click(home);assert.equal(select('#detail').dataset.community,'home','Winner is a one-time moment');
Object.defineProperty(w,'localStorage',{get(){throw Error('Storage denied');}});
await ui.click(home);assert.equal(select('#detail').dataset.community,'home','Winner remains one-time when device storage becomes unavailable');
const create=w.document.createElement('button');create.id='create-club';await ui.click(create);input('[name=name]','The Paper People');input('[name=city]','Chicago');input('[name=state]','IL');const visibility=select('[name=visibility]'),listed=select('#list-club');visibility.value='open';visibility.dispatchEvent(new w.Event('change'));listed.checked=false;listed.dispatchEvent(new w.Event('change'));assert.equal(visibility.value,'hidden');listed.checked=true;listed.dispatchEvent(new w.Event('change'));assert.equal(visibility.value,'open','Relisting preserves the chosen open admission policy');visibility.value='hidden';await submit('#account-create');assert.equal(select('#detail').dataset.community,'started');assert.ok(api.calls.some(c=>c.url.endsWith('bookish_set_visibility')&&c.body.p_visibility==='hidden'));await click('#moment-continue');
// Host drafts stay in their original room, including private meeting addresses.
const originalFetch=w.fetch;w.fetch=async(url,options={})=>{const response=await originalFetch(url,options);if(!url.endsWith('bookish_club_home'))return response;const data=await response.json(),request=JSON.parse(options.body);const value={...data,club:{...data.club,id:request.p_club}};return{...response,json:async()=>value,text:async()=>JSON.stringify(value)};};
await ui.click(home);await hostDesk();await click('#new-meeting');input('[name=title]','Private meeting in club A');input('[name=location]','1418 Private Address, club A');await click('#calendar-next');await click('#back-club-home');
const clubB=w.document.createElement('button');clubB.dataset.home='10000000-0000-4000-8000-000000000002';await ui.click(clubB);await hostDesk();await click('#new-meeting');assert.equal(select('[name=location]').value,'','A different club never restores another room’s private address');assert.equal(select('[name=title]').value,'');input('[name=title]','Club B gathering');input('[name=location]','Club B library');await submit('#room-meeting');const scheduled=api.calls.filter(c=>c.url.endsWith('bookish_schedule_meeting')).at(-1);assert.equal(scheduled.body.p_club,clubB.dataset.home);assert.equal(scheduled.body.p_location,'Club B library');
await ui.click(home);await hostDesk();await click('#new-meeting');assert.equal(select('[name=location]').value,'1418 Private Address, club A','Returning to the same club restores its own draft');assert.equal(select('[name=title]').value,'Private meeting in club A');
dom.window.close();
// Pending requests must survive a reload when persistence is unavailable.
const pendingDOM=new JSDOM('<dialog id="detail"></dialog>',{url:'https://localhost/',runScripts:'outside-only'}),pendingAPI=createFixtureAPI({member:false,role:'member'}),pw=pendingDOM.window;let approved=false;
Object.defineProperty(pw,'localStorage',{get(){throw Error('Storage denied');}});pw.AbortSignal=globalThis.AbortSignal;pw.HTMLDialogElement.prototype.showModal=function(){this.open=true;};pw.HTMLDialogElement.prototype.close=function(){this.open=false;};
pw.fetch=async(url,options={})=>{let data=await pendingAPI.respond(url,options.body?JSON.parse(options.body):{},options.method);if(url.endsWith('bookish-account-join'))approved=true;if(url.endsWith('bookish_my_clubs')&&approved)data=[{...fixtureClub,role:'member'}];return{ok:true,status:200,json:async()=>data,text:async()=>JSON.stringify(data)};};
pw.eval(script+';window.ui=BookishCommunity.community');const pendingUI=pw.ui;pendingUI.init(()=>{},()=>{});const field=s=>{const el=pw.document.querySelector(s);assert.ok(el,s);return el;};
await pendingUI.join('after-hours-chicago',{name:fixtureClub.name});field('[name=email]').value='pending@example.test';await pendingUI.submit(field('#account-email'));field('[name=token]').value='0123';await pendingUI.submit(field('#account-code'));field('[name=display_name]').value='Alex';field('[name=adult]').checked=true;field('[name=terms]').checked=true;await pendingUI.submit(field('#account-terms'));await pendingUI.submit(field('#account-join'));assert.ok(field('#reload-account'));await pendingUI.click(field('#reload-account'));assert.equal(field('#detail').dataset.community,'approved','Pending approval survives denied storage across reload');pendingDOM.window.close();
console.log('Community layout regression checks passed: guest invite, approved/started/winner moments, calendar payload, grouped settings, and hidden club visibility.');
