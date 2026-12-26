import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setup} from './club-switch-fixture.mjs';

const {script,respond,calls,failures,current,f,host,reader}=await setup();
const finish='bookish_finish_book',start='bookish_set_current_book',register='bookish_register_book';
const writes=()=>calls.filter(c=>[finish,start,register].includes(c));
const delay=()=>new Promise(resolve=>setTimeout(resolve,10));
async function launch(user){
 const {window:w}=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'http://localhost/#find',runScripts:'outside-only'});
 w.scrollTo=()=>{};
 w.AbortSignal=AbortSignal;
 w.TextEncoder=TextEncoder;
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;};
 w.fetch=async(url,options={})=>{
  try{return Response.json(await respond(url,JSON.parse(options.body||'{}'),user)??null);}
  catch(error){return Response.json({message:error.message},{status:400});}
 };
 const el=s=>w.document.querySelector(s);
 const wait=async(fn,label)=>{
  for(let i=0;i<400;i++){if(fn())return;await delay();}
  throw Error(label+' '+w.document.body.textContent.slice(-340));
 };
 const click=async s=>{await wait(()=>el(s),s);el(s).click();};
 const input=(s,v,event='input')=>{
  const node=el(s);node.value=v;node.dispatchEvent(new w.Event(event,{bubbles:true}));
 };
 const submit=async s=>{await wait(()=>el(s),s);el(s).requestSubmit();};
 w.eval("(()=>{"+script+"\n})();");
 await click('[data-tab=me]');await click('#sign-in');
 await wait(()=>el('#account-email'),'email');
 input('[name=email]','club@example.test');await submit('#account-email');
 await wait(()=>el('#account-code'),'fixture');
 input('[name=token]','0123');await submit('#account-code');
 await click('[data-home]');await click('#open-menu');
 await click('.menu-tools summary');
 return {w,el,wait,click,input,submit};
}
try{
 await assert.rejects(f.rpc(host,start,[f.club,'yellowface']),/Finish your current chapter together/);
 const {w,el,wait,click,input,submit}=await launch(host);
 const form='#room-book',pick=form+' select',yes='#switch-book .primary',no='#switch-book .secondary';
 const desk=async()=>{await click('.menu-tools [data-room-tab=manage]');await wait(()=>el(form),'host desk');};
 const reopen=async()=>{await click('#open-menu');await click('.menu-tools summary');await desk();};
 const book=async title=>wait(()=>el('.reading-book h2')?.textContent===title,title);
 const ask=async()=>{await submit(form);await wait(()=>el(yes),'switch');};
 await desk();
 input(form+' [data-book-query]','East of Eden');
 await click(form+' [data-book-hit]');
 await wait(()=>el(pick).value==='OL23166W','selection');
 await ask();
 assert.equal(w.document.activeElement.textContent,'Finish Fourth Wing and start East of Eden?');
 await click(no);
 await wait(()=>!el(yes),'cancel');
 assert.equal(el(pick).value,'OL23166W');
 assert.deepEqual(writes(),[]);
 assert.equal((await current()).title,'Fourth Wing');
 await ask();
 el('#switch-book').dispatchEvent(new w.Event('cancel',{cancelable:true}));
 await wait(()=>!el(yes),'Escape');
 assert.equal(w.document.activeElement,el(form+' [type=submit]'));
 await delay();
 await ask();w.history.back();
 await wait(()=>!el(yes),'Back');
 assert.deepEqual(writes(),[]);
 await ask();
 const confirm=el(yes);confirm.click();confirm.click();
 await book('East of Eden');
 assert.deepEqual(writes(),[register,finish,start]);
 assert.equal((await current()).title,'East of Eden');
 await click('#our-shelf');await wait(()=>el('.shelf-history h2'),'shelf');
 assert.equal(el('.shelf-history h2').textContent,'Fourth Wing');
 const library=await f.rpc(reader,'bookish_library',[f.club]);
 assert.equal(library.books.find(row=>row.book.id==='fourth-wing').status,'finished');
 await click('#back-club-home');await reopen();
 const manual=async title=>{
  input('[data-book-title]',title);input('[data-book-author]','John Steinbeck');
  await click('[data-book-add]');await wait(()=>el(pick).value.startsWith('manual-'),'manual pick');
 };
 calls.length=0;
 await manual(' east OF eden ');await submit(form);await book('East of Eden');
 assert.deepEqual(writes(),[start]);
 await reopen();await manual('The Pearl');
 calls.length=0;
 const fetchFixture=w.fetch;
 w.fetch=async(url,options)=>{
  if(url.endsWith(register))throw TypeError('Failed to fetch');
  return fetchFixture(url,options);
 };
 await ask();await click(yes);
 await wait(()=>el(form+' .form-message')?.textContent.includes('connection'),'network failure');
 assert.deepEqual(writes(),[]);
 w.fetch=fetchFixture;
 failures.set(register,'You can add up to 50 new books per day. Try again tomorrow.');
 await ask();await click(yes);
 await wait(()=>el(form+' .form-message')?.textContent.includes('50 new books'),'registration refusal');
 assert.deepEqual(writes(),[register]);
 assert.equal((await current()).title,'East of Eden');
 calls.length=0;
 failures.set(start,'raw constraint error');
 await ask();await click(yes);
 await wait(()=>el(yes)?.textContent==='Try starting again','retry');
 assert.match(el('#switch-question').textContent,/East of Eden is finished. We couldn’t start The Pearl/);
 assert.doesNotMatch(el('#switch-book').textContent,/constraint|connection/);
 assert.equal(await current(),null);
 await click(yes);await book('The Pearl');
 assert.deepEqual(writes(),[register,finish,start,start]);
 assert.equal((await current()).title,'The Pearl');
 await reopen();input(pick,'fourth-wing','change');
 failures.set(start,'Finish your current chapter together before starting another book.');
 await ask();await click(yes);await wait(()=>el('#switch-note')?.textContent.startsWith('Finish your current'),'safe reason');
 await click(no);await wait(()=>!el(yes),'close');
 assert.equal(await current(),null);
 assert.ok(!el('.reading-book'));
 await reopen();input(pick,'fourth-wing','change');calls.length=0;
 await submit(form);await book('Fourth Wing');assert.deepEqual(writes(),[start]);
 await reopen();input(pick,'fourth-wing','change');calls.length=0;
 await submit(form);await book('Fourth Wing');assert.deepEqual(writes(),[start]);
 // Drop replies after SQL commits, and lose the first reconciliation read too.
 const home='bookish_club_home';
 let drop=finish,offline=true;
 w.fetch=async(url,options)=>{
  if(offline&&url.endsWith(home))throw TypeError('Offline');
  const result=await fetchFixture(url,options);
  if(drop&&url.endsWith(drop)&&result.ok){drop=null;throw TypeError('Lost reply');}
  return result;
 };
 await reopen();await manual('Travels with Charley');calls.length=0;
 await ask();await click(yes);
 await wait(()=>el(yes)?.textContent==='Check again','unconfirmed finish');
 assert.match(el('#switch-question').textContent,/couldn’t confirm/);
 assert.deepEqual(writes(),[register,finish]);
 offline=false;await click(yes);
 await wait(()=>el(yes)?.textContent==='Try starting again','confirmed empty club');
 assert.equal(await current(),null);
 await click(yes);await book('Travels with Charley');
 assert.deepEqual(writes(),[register,finish,start]);
 await reopen();input(pick,'fourth-wing','change');calls.length=0;drop=start;
 await ask();await click(yes);await book('Fourth Wing');
 assert.equal(drop,null);
 assert.deepEqual(writes(),[finish,start]);
 assert.equal((await current()).title,'Fourth Wing');
 // A request that never reached SQL still needs the original finish.
 await reopen();await manual('Cannery Row');calls.length=0;
 w.fetch=async(url,options)=>{
  if(url.endsWith(finish))throw TypeError('Offline');
  return fetchFixture(url,options);
 };
 await ask();await click(yes);
 await wait(()=>el(yes)?.textContent==='Try finishing again','confirmed previous book');
 assert.deepEqual(writes(),[register]);
 w.fetch=fetchFixture;await click(yes);await book('Cannery Row');
 assert.deepEqual(writes(),[register,finish,start]);
 w.close();
 const member=await launch(reader);
 assert.equal(member.el('[data-room-tab=manage],#room-book,#switch-book'),null);
 member.w.close();
 console.log('Club switch passed with real SQL, including cancel, shelf, manual entry, partial failure, retry, and member access.');
}finally{await f.db.close();}
