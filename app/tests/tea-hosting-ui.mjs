// Focused community render and behavior checks. Bundles into memory only.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { JSDOM } from 'jsdom';
import { createFixtureAPI } from './fixtures.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const result=await build({root,configFile:false,logLevel:'silent',build:{write:false,minify:false,lib:{entry:new URL('../src/community.ts',import.meta.url).pathname,name:'BookishCommunity',formats:['iife']}}});
const script=(Array.isArray(result)?result[0]:result).output.find(file=>file.type==='chunk').code;
async function launch(role='host'){
 const api=createFixtureAPI({role});
 const dom=new JSDOM('<!doctype html><dialog id="detail"></dialog>',{url:'https://localhost/',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window;w.AbortSignal=globalThis.AbortSignal;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.fetch=async(url,options={})=>{const body=options.body?JSON.parse(options.body):{};const data=await api.respond(url,body,options.method);return{ok:!data?.$status,status:data?.$status||200,json:async()=>data,text:async()=>JSON.stringify(data)};};
 w.eval(script+'\nwindow.testCommunity=BookishCommunity.community;');
 const ui=w.testCommunity;ui.init(()=>{},()=>{});
 const select=s=>{const node=w.document.querySelector(s);assert.ok(node,s);return node;};
 const click=async s=>ui.click(select(s));
 const input=(s,value)=>{const node=select(s);node.value=value;node.dispatchEvent(new w.Event('input',{bubbles:true}));return node;};
 const submit=async s=>ui.submit(select(s));
 await ui.join('after-hours-chicago');
 input('[name=email]','reader@example.test');await submit('#account-email');
 return{dom,w,api,ui,select,click,input,submit};
}
const t=await launch();
assert.equal(t.w.document.querySelectorAll('.code-boxes span').length,4,'Email sign-in starts with four digit boxes');
assert.equal(t.select('#email-code').hasAttribute('maxlength'),false,'The browser must pass the complete paste to the digit filter');
t.input('#email-code','a012345');assert.equal(t.select('#email-code').value,'0123','Paste strips non-digits and limits entry to four digits');
assert.equal(t.w.document.querySelectorAll('.code-boxes span').length,4,'Pasting does not expand the code field');
t.input('#email-code','0123');await t.submit('#account-code');t.input('[name=display_name]','Alex');for(const name of ['adult','terms'])t.select(`[name=${name}]`).checked=true;await t.submit('#account-terms');
const open=t.w.document.createElement('button');open.dataset.home='10000000-0000-4000-8000-000000000001';await t.ui.click(open);
assert.ok(t.select('.tea-feed'));assert.equal(t.w.document.querySelector('.take-sealed'),null);assert.match(t.select('.bookmark-note').textContent,/Jamie/);assert.equal(t.w.document.querySelector('.take-sealed [data-sip]'),null);
await t.click('[data-sip]');assert.equal(t.select('[data-sip]').getAttribute('aria-pressed'),'true');
await t.click('#new-take');t.input('[name=body]','My bookish thought.');t.input('[name=page]','180');await t.submit('#room-take');assert.match(t.select('.tea-feed').textContent,/My bookish thought/);
assert.ok(!t.api.calls.some(c=>c.url.includes('bookish_post_take')));
// Your own bookmark can only be deleted. Somebody else's can only be reported, blocked, or hidden.
const dots=words=>[...t.w.document.querySelectorAll('.bookmark-note')].find(n=>n.textContent.includes(words)).querySelector('[data-content]');
assert.equal(dots('My bookish thought').getAttribute('aria-label'),'Delete my bookmark');
await t.ui.click(dots('My bookish thought'));
assert.equal(t.w.document.querySelector('#account-report'),null);assert.doesNotMatch(t.select('#detail').textContent,/Report|Block|Hide/);
assert.match(t.select('.report-target').textContent,/My bookish thought/);
await t.click('#delete-mine');assert.match(t.select('.delete-warning').textContent,/everyone, along with any replies.*can’t undo/);
assert.ok(!t.api.calls.some(c=>c.url.endsWith('bookish_bookmark_action')),'Nothing is deleted before the confirm step');
await t.click('[data-room-tab=tea]');assert.match(t.select('.tea-feed').parentElement.textContent,/My bookish thought/,'Keep it keeps it');
await t.ui.click(dots('My bookish thought'));await t.click('#delete-mine');await t.submit('#account-report');
const deleted=t.api.calls.filter(c=>c.url.endsWith('bookish_bookmark_action'));
assert.equal(deleted.length,1);assert.deepEqual([deleted[0].body.p_action,deleted[0].body.p_reason],['delete',null]);
assert.doesNotMatch(t.select('.bookmark-room').textContent,/My bookish thought/);
assert.match(t.select('.bookmark-note [data-content]').getAttribute('aria-label'),/^Report, hide, or block/);
await t.click('.bookmark-note [data-content]');assert.ok(t.select('#account-report [value=block]'));assert.equal(t.w.document.querySelector('#delete-mine'),null);
const back=t.w.document.createElement('button');back.dataset.roomTab='tea';await t.ui.click(back);
await t.click('[data-take-id="70000000-0000-4000-8000-000000000001"] [data-thread]');assert.ok(t.select('.bookmark-thread'));await t.click('#reply-take');assert.ok(t.select('#room-take'));await t.click('#cancel-take');
await t.click('#back-club-home');await t.click('[data-room-tab=home]');assert.ok(t.select('.shared-shelf'));await t.click('#share-reading');assert.equal(t.select('#share-reading').getAttribute('aria-checked'),'true');
await t.click('#log-page');t.input('[name=page]','247');await t.submit('#room-reading');assert.ok(t.api.calls.some(c=>c.url.endsWith('bookish_log_bookmark_page')&&c.body.p_page===247&&c.body.p_request));
await t.click('[data-room-tab=meet]');
// Waking the phone redraws the club. It must never open on top of club night.
const nights=t.api.calls.filter(c=>c.url.endsWith('bookish_club_home')).length;
await t.click('[data-night=questions]');assert.ok(t.select('#club-night'));
assert.equal(t.api.calls.filter(c=>c.url.endsWith('bookish_club_home')).length,nights+1,'Club night starts from the current date, book, and members');
const shell=t.select('#detail');shell.innerHTML='';t.ui.rendered();assert.equal(shell.innerHTML,'','The club stays put while the table phone is out');
t.select('#club-night').dispatchEvent(new t.w.Event('cancel',{cancelable:true}));assert.equal(t.w.document.querySelector('#club-night'),null);
assert.ok(t.select('.cn-meet-links'),'The club comes back when club night closes');
await t.click('[data-rsvp=yes]');assert.equal(t.select('[data-rsvp=yes]').getAttribute('aria-pressed'),'true');assert.match(t.select('.bring-list').textContent,/Claimed by a reader/);assert.equal(t.w.document.querySelectorAll('[data-claim]').length,1,'Redacted claimed item is occupied');
await t.click('[data-claim]');assert.match(t.select('[data-claim]').textContent,/Release/);
t.input('#room-bring [name=label]','A pot of tea');await t.submit('#room-bring');assert.match(t.select('.bring-list').textContent,/A pot of tea/);
await t.click('#open-notifications');assert.ok(t.select('.notification-list'));assert.ok(!t.select('.notification-list').textContent.includes('I had to put the book'));await t.click('#mark-all-read');assert.equal(t.w.document.querySelectorAll('.notification-row.unread').length,0);
await t.click('#back-club-home');await t.click('[data-room-tab=manage]');assert.ok(t.select('.host-reports'));assert.ok(t.select('[data-moderate]'));
await t.click('[data-room-tab=tea]');await t.click('[data-take-id="70000000-0000-4000-8000-000000000001"] [data-thread]');await t.click('#reply-take');t.input('[name=body]','Reply draft survives sign-in.');t.input('[name=page]','180');const parentID=t.api.calls.filter(c=>c.url.endsWith('bookish_bookmarks')&&c.body.p_parent).at(-1).body.p_parent;
t.api.failNext('bookish_leave_bookmark');await t.submit('#room-take');assert.ok(t.select('#account-email'));await t.submit('#account-email');t.input('#email-code','0123');await t.submit('#account-code');assert.equal(t.select('#room-take [name=body]').value,'Reply draft survives sign-in.');await t.submit('#room-take');assert.equal(t.api.calls.filter(c=>c.url.endsWith('bookish_leave_bookmark')).at(-1).body.p_parent,parentID,'Reauthentication must preserve the reply resource and draft');
await t.click('#back-club-home');await t.click('[data-room-tab=tea]');const originalFetch=t.w.fetch;let omit=false;t.w.fetch=async(url,options={})=>{if(omit&&String(url).endsWith('bookish_bookmarks'))return{ok:true,status:200,text:async()=>JSON.stringify([])};return originalFetch(url,options);};omit=true;await t.click('[data-thread]');assert.equal(t.w.document.querySelectorAll('.bookmark-note').length,0,'A freshly omitted take must never render its cached body');t.w.fetch=originalFetch;
await t.ui.openMessage('bookish://message/take/70000000-0000-4000-8000-000000000003');
assert.equal(t.w.document.querySelector('.bookmark-thread'),null,'Old links cannot open a bookmark');
await t.click('[data-room-tab=tea]');await t.click('[data-take-id="70000000-0000-4000-8000-000000000001"] [data-thread]');
t.api.failNext('bookish_sip_bookmark');await t.click('[data-sip]');await t.submit('#account-email');t.input('#email-code','0123');await t.submit('#account-code');assert.equal(t.select('.bookmark-thread [data-take-id]').dataset.takeId,'70000000-0000-4000-8000-000000000001','Sip reauthentication restores a fresh authorized thread');
await t.click('#back-club-home');await t.click('[data-room-tab=tea]');let release,arrivedResolve;const arrived=new Promise(resolve=>{arrivedResolve=resolve;});const freshFetch=t.w.fetch;t.w.fetch=async(url,options={})=>{if(String(url).endsWith('bookish_bookmarks'))await new Promise(resolve=>{release=resolve;arrivedResolve();});return freshFetch(url,options);};const refresh=t.w.document.createElement('button');refresh.id='refresh-tea';const refreshing=t.ui.click(refresh);await arrived;const beta=t.w.document.createElement('button');beta.dataset.home='10000000-0000-4000-8000-000000000002';await t.ui.click(beta);assert.ok(!t.api.calls.some(c=>c.url.endsWith('bookish_club_home')&&c.body.p_club===beta.dataset.home),'Club navigation waits for active private requests');
if(release)release();await refreshing;t.w.fetch=freshFetch;
assert.ok(!t.api.calls.some(c=>c.url.endsWith('bookish_message_card')&&c.body.p_kind==='take'));
t.dom.window.close();console.log('Tea and hosting interaction checks passed.');

const sharedBooks=new Map();let pickedBook=null,nominees=[];
function attachBooks(context){
 const respond=context.api.respond.bind(context.api);
 context.api.respond=async(url,body={},method='GET')=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/bookish_books'))return [...sharedBooks.values()];
  if(path.endsWith('/bookish_register_book')){const b=body.p_book;sharedBooks.set(b.id,{id:b.id,title:b.t,authors:[b.a],pages:b.p??null,first_year:b.year??null,ol_work_id:b.ol??null,cover_id:b.c??null,moods:[]});return b.id;}
  if(path.endsWith('/bookish_set_current_book')){pickedBook=sharedBooks.get(body.p_book);return null;}
  if(path.endsWith('/bookish_open_vote')){nominees=body.p_books;return '50000000-0000-4000-8000-000000000001';}
  if(path.endsWith('/bookish_vote_tally'))return nominees.map((id,i)=>({option_id:`60000000-0000-4000-8000-00000000000${i+1}`,book_id:id,ballots:0}));
  const result=await respond(url,body,method);
  if(path.endsWith('/bookish_club_home'))return {...result,current_book:pickedBook||result.current_book,votes:nominees.length?[{...result.votes[0],options:nominees.map(id=>({book_id:id})),closes_at:new Date(Date.now()+3600000).toISOString()}]:[]};
  return result;
 };
 const fetch=context.w.fetch;
 context.w.fetch=async(url,options)=>String(url).startsWith('https://openlibrary.org/search.json?')?{ok:true,json:async()=>({docs:[{key:'/works/OL23166W',title:'East of Eden',author_name:['John Steinbeck'],cover_i:11386937}]})}:fetch(url,options);
}
async function enterBookClub(context){
 context.input('#email-code','0123');await context.submit('#account-code');context.input('[name=display_name]','Alex');
 for(const name of ['adult','terms'])context.select(`[name=${name}]`).checked=true;await context.submit('#account-terms');
 const open=context.w.document.createElement('button');open.dataset.home='10000000-0000-4000-8000-000000000001';await context.ui.click(open);
}
async function waitForBook(fn){for(let i=0;i<100;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,10));}throw Error('Book picker result did not arrive');}
const hostBooks=await launch();attachBooks(hostBooks);await enterBookClub(hostBooks);
await hostBooks.click('#open-menu');await hostBooks.click('[data-room-tab=manage]');hostBooks.input('#room-book [data-book-query]','east of eden');
await waitForBook(()=>hostBooks.w.document.querySelector('[data-book-hit]'));
hostBooks.select('[data-book-hit]').click();await waitForBook(()=>hostBooks.select('#room-book [name=book]').value==='OL23166W');
const declined=hostBooks.submit('#room-book');
await waitForBook(()=>hostBooks.w.document.querySelector('#switch-book'));
assert.ok(hostBooks.ui.back(),'Android Back cancels only the book change');
await declined;
assert.equal(hostBooks.select('#room-book [name=book]').value,'OL23166W');
await new Promise(resolve=>setTimeout(resolve,10));
const switching=hostBooks.submit('#room-book');
await waitForBook(()=>hostBooks.w.document.querySelector('#switch-book'));
assert.equal(hostBooks.select('#switch-question').textContent,'Finish The Midnight Library and start East of Eden?');
hostBooks.select('#switch-book .primary').click();
await switching;
assert.match(hostBooks.select('.reading-book').textContent,/East of Eden/);
await hostBooks.click('[data-room-tab=votes]');
hostBooks.input('#room-vote [data-book-query]','east of eden');hostBooks.select('[data-book-hit]').click();
await waitForBook(()=>[...hostBooks.select('#room-vote [name=books]').selectedOptions].some(o=>o.value==='OL23166W'));
hostBooks.input('#room-vote [data-book-title]','Our Local Story');hostBooks.input('#room-vote [data-book-author]','Local Author');hostBooks.select('[data-book-add]').click();
await waitForBook(()=>hostBooks.select('#room-vote [name=books]').selectedOptions.length===2);
hostBooks.input('#room-vote [name=closes]','2030-01-01T18:00');await hostBooks.submit('#room-vote');
assert.match(hostBooks.select('.room-votes').textContent,/Our Local Story/);
assert.match(hostBooks.select('.room-votes').textContent,/Local Author/);
assert.equal(hostBooks.w.localStorage.getItem('bookish.selectedBooks'),null,'Club picks never persist in the device selection store');
hostBooks.dom.window.close();
const memberBooks=await launch('member');attachBooks(memberBooks);await enterBookClub(memberBooks);
await memberBooks.click('[data-room-tab=home]');
assert.match(memberBooks.select('.reading-book').textContent,/East of Eden/);
await memberBooks.click('[data-room-tab=votes]');assert.match(memberBooks.select('.room-votes').textContent,/Our Local Story/);
assert.match(memberBooks.select('.room-votes').textContent,/Local Author/);
assert.equal(memberBooks.w.localStorage.getItem('bookish.selectedBooks'),null,'Server-loaded club titles stay in memory');
memberBooks.dom.window.close();
console.log('Any-book club checks passed: live current-book selection, manual vote nomination, and another member loading shared book metadata.');
