import assert from 'node:assert/strict';
import test,{afterEach} from 'node:test';
import type {TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {createBookSearch,searchBooks} from '../src/book-search.ts';
import {bindBookPickers,bookPicker} from '../src/book-picker.ts';
import {renderBookResults} from '../src/book-picker-results.ts';
import {data} from '../src/data.ts';
import type {Book} from '../src/domain.ts';

const eden={docs:[{key:'/works/OL23166W',title:'East of Eden',author_name:['John Steinbeck'],first_publish_year:1952}]};
const other={docs:[{key:'/works/OL1W',title:'Other Book',author_name:['Other Writer']}]};
const googleRows={items:[{volumeInfo:{title:'Journal of a Novel',authors:['John Steinbeck']}}]};
const curated:Book={id:'eden-guide',t:'The Eden Guide',a:'A Local Reader',p:100,ol:null,c:null,m:[]};
const searching='Searching for your book...';
const failed="Search isn't answering right now. Try again, or add your book below.";
const failedWithRows="Search isn't answering right now.";
const noMatch='No matches yet. Try a title, an author, or add your book below.';

// Real fetch responses, so the shipped status handling is what gets tested.
type Reply={status?:number;body?:unknown;text?:string;error?:true;after?:number;hang?:true};
type Call={host:string;q:string;signal:AbortSignal};
function network(t:TestContext,openLibrary:Reply[]|((q:string,attempt:number)=>Reply),google:Reply={status:429}){
 t.mock.timers.enable({apis:['setTimeout']});
 const calls:Call[]=[],attempts=new Map<string,number>();
 const request=async(url:string|URL|Request,options?:RequestInit)=>{
  const u=new URL(String(url)),host=u.host==='openlibrary.org'?'ol':'google',q=u.searchParams.get('q')!,signal=options!.signal!;
  calls.push({host,q,signal});
  const attempt=(attempts.get(host+q)||0)+1;attempts.set(host+q,attempt);
  const reply=host==='google'?google:typeof openLibrary==='function'?openLibrary(q,attempt):openLibrary[Math.min(attempt,openLibrary.length)-1];
  // Hung requests settle on abort, as a browser fetch does.
  if(reply.hang)return new Promise<Response>((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  // Slow requests ignore abort, the worst case for a stale paint.
  if(reply.after)await new Promise(resolve=>setTimeout(resolve,reply.after));
  if(reply.error)throw new TypeError('Failed to fetch');
  return new Response(reply.text??JSON.stringify(reply.body??{}),{status:reply.status||200});
 };
 t.mock.method(globalThis,'fetch',request);
 return {calls,count:(host:string)=>calls.filter(c=>c.host===host).length};
}
const flush=async()=>{for(let i=0;i<8;i++)await new Promise<void>(resolve=>setImmediate(resolve));};
const wait=async(t:TestContext,ms:number)=>{t.mock.timers.tick(ms);await flush();};

// A new request function per search keeps the shared result cache out of the way.
function engine(books:Book[]=[]){
 const shown:{titles:string[];state:string}[]=[];
 const search=createBookSearch(()=>books,(rows,state)=>{shown.push({titles:rows.map(b=>b.t),state});},async(url,signal)=>{
  const r=await fetch(url,{signal});if(!r.ok)throw Object.assign(Error('search'),{status:r.status});return r.json();
 });
 return {search,shown,last:()=>shown.at(-1)!};
}

let query=0,cleanup=()=>{};
afterEach(()=>{cleanup();cleanup=()=>{};});
// The picker uses the shipped request and its shared cache, so each test searches its own spelling.
const unique=(text:string)=>`${text} ${++query}`;
function picker(books:Book[]=[]){
 const dom=new JSDOM(`<form>${bookPicker('book')}</form>`,{pretendToBeVisual:true}),w=dom.window,document=w.document;
 const saved=['MutationObserver','Option','Event'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)] as const);
 for(const [key] of saved)Object.defineProperty(globalThis,key,{value:(w as any)[key],configurable:true,writable:true});
 data.books=books;
 const input=document.querySelector<HTMLInputElement>('[data-book-query]')!,results=document.querySelector<HTMLElement>('[data-book-results]')!;
 bindBookPickers(document.body);
 // Each distinct message is one live region announcement.
 const said:string[]=[];let previous='';
 const observer=new w.MutationObserver(()=>{const text=status();if(text!==previous&&text)said.push(text);previous=text;});
 const status=()=>[...results.childNodes].filter(n=>n.nodeName!=='UL').map(n=>n.textContent).join('').replace(/Try again$/,'').trim();
 observer.observe(results,{childList:true,subtree:true,characterData:true});
 cleanup=()=>{
  document.body.replaceChildren();observer.disconnect();data.books=[];
  for(const [key,descriptor] of saved)descriptor?Object.defineProperty(globalThis,key,descriptor):delete (globalThis as any)[key];
 };
 return {document,input,results,said,status,
  type(value:string){input.value=value;input.dispatchEvent(new w.Event('input',{bubbles:true}));},
  key(key:string){input.dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));},
  retry:()=>results.querySelector<HTMLButtonElement>('[data-book-retry]'),
  rows:()=>[...results.querySelectorAll('li strong')].map(n=>n.textContent)};
}

for(const [name,reply] of Object.entries({
 'a network error':{error:true},'HTTP 500':{status:500},'HTTP 503':{status:503},'HTTP 429':{status:429},
 'unreadable JSON':{text:'<html>busy</html>'},'a body with no results list':{body:{error:'busy'}},
} as Record<string,Reply>))test(`Open Library recovers by itself after ${name}`,async t=>{
 const net=network(t,[reply,{body:eden}]),p=picker();
 p.type(unique('east of eden'));assert.equal(p.status(),searching);
 await wait(t,150);assert.equal(net.count('ol'),1);assert.equal(p.status(),searching);
 await wait(t,599);assert.equal(net.count('ol'),1);assert.equal(p.status(),searching);
 await wait(t,1);
 assert.deepEqual(p.rows(),['East of Eden']);assert.equal(p.status(),'');assert.equal(p.retry(),null);
 assert.equal(net.count('ol'),2);assert.equal(net.count('google'),1);assert.deepEqual(p.said,[searching]);
});

test('an Open Library answer at 7 seconds still lands',async t=>{
 const net=network(t,[{body:eden,after:7000}]),p=picker();
 p.type(unique('east of eden'));await wait(t,150);await wait(t,6999);assert.equal(p.status(),searching);
 await wait(t,1);assert.deepEqual(p.rows(),['East of Eden']);assert.equal(net.calls.length,2);
});

test('two Open Library failures say search failed, never that nothing matched',async t=>{
 const net=network(t,[{status:503}]),p=picker();
 p.type(unique('east of eden'));await wait(t,150);await wait(t,600);
 assert.equal(p.status(),failed);assert.equal(p.retry()?.type,'button');assert.equal(p.retry()?.textContent,'Try again');
 assert.deepEqual(p.said,[searching,failed]);
 await wait(t,20000);assert.equal(net.count('ol'),2);assert.equal(net.count('google'),1);
});

test('a healthy empty Open Library answer is a real no match, even with Google limited',async t=>{
 const net=network(t,[{body:{docs:[]}}]),p=picker();
 p.type(unique('zzqx'));assert.equal(p.status(),searching);
 await wait(t,149);assert.equal(p.status(),searching);await wait(t,1);
 assert.equal(p.status(),noMatch);assert.equal(p.retry(),null);assert.deepEqual(p.said,[searching,noMatch]);
 await wait(t,20000);assert.equal(net.calls.length,2);
});

for(const status of [400,404])test(`HTTP ${status} fails after one call`,async t=>{
 const net=network(t,[{status}]),p=picker();
 p.type(unique('east of eden'));await wait(t,150);assert.equal(p.status(),failed);
 await wait(t,20000);assert.equal(net.count('ol'),1);assert.equal(net.count('google'),1);
});

test('a hung Open Library fails at 10 seconds and its request is aborted',async t=>{
 const net=network(t,[{hang:true}]),p=picker();
 p.type(unique('east of eden'));await wait(t,150);await wait(t,9999);
 assert.equal(p.status(),searching);assert.ok(net.calls.every(c=>!c.signal.aborted));
 await wait(t,1);assert.equal(p.status(),failed);assert.ok(net.calls.every(c=>c.signal.aborted));
 await wait(t,20000);assert.equal(net.calls.length,2);
});

test('the 10 seconds cover both attempts',async t=>{
 const net=network(t,(_,attempt)=>attempt===1?{status:503,after:9000}:{hang:true}),p=picker();
 p.type(unique('east of eden'));await wait(t,150);await wait(t,9000);await wait(t,600);assert.equal(net.count('ol'),2);
 await wait(t,400);assert.equal(p.status(),failed);
 await wait(t,20000);assert.equal(net.count('ol'),2);
});

test('a failure too close to the limit ends in failed without another call',async t=>{
 const net=network(t,[{status:503,after:9700}]),p=picker();
 p.type(unique('east of eden'));await wait(t,150);await wait(t,9700);assert.equal(p.status(),searching);
 await wait(t,300);assert.equal(p.status(),failed);await wait(t,20000);assert.equal(net.count('ol'),1);
});

test('cancel or a new query during the retry wait makes no extra call and paints nothing old',async t=>{
 const net=network(t,q=>q==='second'?{body:other}:{status:503});
 const a=engine();a.search.update('first');await wait(t,150);const before=a.shown.length;
 a.search.cancel();await wait(t,20000);
 assert.equal(net.calls.length,2);assert.equal(a.shown.length,before,'cancel is not a failure');
 const b=engine();b.search.update('first');await wait(t,150);await wait(t,300);b.search.update('second');
 await wait(t,150);await wait(t,20000);
 assert.equal(net.calls.filter(c=>c.host==='ol'&&c.q==='first').length,2);
 assert.deepEqual(b.last(),{titles:['Other Book'],state:'done'});b.search.cancel();
});

test('a new query during attempt two keeps the old answer off the screen',async t=>{
 network(t,(q,attempt)=>q==='second'?{body:other}:attempt===1?{status:503}:{body:eden,after:3000});
 const a=engine();a.search.update('first');await wait(t,150);await wait(t,600);a.search.update('second');
 await wait(t,150);await wait(t,20000);
 assert.ok(!a.shown.some(s=>s.titles.includes('East of Eden')||s.state==='failed'));
 assert.deepEqual(a.last(),{titles:['Other Book'],state:'done'});a.search.cancel();
});

test('a slow first query never overwrites the second',async t=>{
 network(t,q=>q==='second'?{body:other}:{body:eden,after:7000});
 const a=engine();a.search.update('first');await wait(t,150);a.search.update('second');await wait(t,150);
 const settled=a.shown.length;assert.deepEqual(a.last(),{titles:['Other Book'],state:'done'});
 await wait(t,20000);assert.equal(a.shown.length,settled);a.search.cancel();
});

test('Open Library failing first waits for Google before saying search failed',async t=>{
 network(t,[{status:400}],{body:{items:[]},after:2000});
 const a=engine();a.search.update('east of eden');await wait(t,150);assert.equal(a.last().state,'searching');
 await wait(t,2000);assert.deepEqual(a.last(),{titles:[],state:'failed'});a.search.cancel();
});

test('a Google timeout does not turn a healthy Open Library answer into a failure',async t=>{
 network(t,[{body:eden}],{hang:true});
 const a=engine();a.search.update('east of eden');await wait(t,150);assert.deepEqual(a.last(),{titles:['East of Eden'],state:'searching'});
 await wait(t,10000);assert.deepEqual(a.last(),{titles:['East of Eden'],state:'done'});a.search.cancel();
});

test('rows stay when Open Library fails, with one small way to try again below them',async t=>{
 network(t,[{status:503}],{body:googleRows});const p=picker([curated]);
 p.type('eden');assert.deepEqual(p.rows(),['The Eden Guide'],'catalog rows are immediate');
 await wait(t,150);assert.deepEqual(p.rows(),['The Eden Guide','Journal of a Novel']);assert.equal(p.retry(),null);
 const row=p.results.querySelector('li')!;
 await wait(t,600);
 assert.equal(p.results.querySelector('li'),row);assert.deepEqual(p.rows(),['The Eden Guide','Journal of a Novel']);
 assert.equal(p.status(),failedWithRows);assert.ok(p.retry());assert.equal(p.results.lastElementChild!.contains(p.retry()),true);
 assert.deepEqual(p.said,[failedWithRows]);
});

test('Try again reruns the same query once, ignores repeat presses, and keeps keyboard focus',async t=>{
 let up=false;const net=network(t,()=>up?{body:eden,after:1000}:{status:503}),p=picker(),q=unique('east of eden');
 p.type(q);await wait(t,150);await wait(t,600);
 const button=p.retry()!;button.focus();assert.equal(p.document.activeElement,button);
 button.click();assert.equal(p.status(),searching);assert.equal(p.document.activeElement,button);
 assert.equal(button.getAttribute('aria-disabled'),'true');
 for(const ms of [100,50,300,300]){button.click();await wait(t,ms);}
 assert.equal(net.count('ol'),4,'one press is one search, even in its retry wait');assert.equal(net.count('google'),2);
 assert.equal(p.status(),failed);assert.equal(p.retry(),button);assert.equal(p.document.activeElement,button);
 assert.equal(button.hasAttribute('aria-disabled'),false);
 up=true;button.click();await wait(t,150);await wait(t,1000);
 assert.deepEqual(p.rows(),['East of Eden']);assert.equal(p.retry(),null);
 assert.equal(p.document.activeElement,p.results,'focus stays in the results');
 assert.deepEqual(p.said,[searching,failed,searching,failed,searching]);
 assert.ok(net.calls.every(c=>c.q===q));
});

test('Try again keeps focus out of the body when nothing matches, and never takes it from the search field',async t=>{
 let reply:Reply={status:400};network(t,()=>reply);const p=picker();
 p.input.focus();p.type(unique('zzqx'));await wait(t,150);assert.equal(p.document.activeElement,p.input);
 reply={body:{docs:[]}};p.retry()!.click();await wait(t,150);
 assert.equal(p.status(),noMatch);assert.equal(p.document.activeElement,p.input);
 reply={status:400};p.type(unique('zzqx'));await wait(t,150);p.retry()!.focus();
 reply={body:{docs:[]}};p.retry()!.click();await wait(t,150);
 assert.equal(p.status(),noMatch);assert.equal(p.document.activeElement,p.results);
});

test('Try again below rows keeps the rows and appends what comes back',async t=>{
 let up=false;network(t,()=>up?{body:eden}:{status:400});const p=picker([curated]);
 p.type('eden guide');await wait(t,150);const row=p.results.querySelector('li'),button=p.retry()!;button.focus();
 up=true;button.click();assert.equal(p.status(),searching);assert.equal(p.document.activeElement,button);assert.equal(p.results.querySelector('li'),row);
 await wait(t,150);assert.equal(p.results.querySelector('li'),row);assert.deepEqual(p.rows(),['The Eden Guide','East of Eden']);
 assert.equal(p.retry(),null);assert.equal(p.status(),'');assert.notEqual(p.document.activeElement,p.document.body);
});

test('Return still retries a failed search',async t=>{
 let up=false;const net=network(t,()=>up?{body:eden}:{status:400}),p=picker();
 p.type(unique('east of eden'));await wait(t,150);assert.equal(p.status(),failed);
 up=true;p.key('Enter');await wait(t,150);assert.deepEqual(p.rows(),['East of Eden']);assert.equal(net.count('ol'),2);
});

test('clearing the field clears the failure',async t=>{
 network(t,[{status:400}]);const p=picker();
 p.type(unique('east of eden'));await wait(t,150);assert.equal(p.status(),failed);
 p.type('');assert.equal(p.results.textContent,'');assert.equal(p.retry(),null);
});

test('searchBooks alone retries too, and reports a cancel as neither done nor failed',async t=>{
 const net=network(t,[{status:503},{body:eden}]);
 const found=searchBooks([],'east of eden');await flush();await wait(t,600);
 assert.deepEqual((await found).map(b=>b.t),['East of Eden']);assert.equal(net.count('ol'),2);
 const states:string[]=[],controller=new AbortController();
 const cancelled=searchBooks([],'later',undefined,controller.signal,undefined,undefined,undefined,undefined,state=>states.push(state));
 await flush();controller.abort();await cancelled;await wait(t,20000);
 assert.ok(!states.some(s=>s==='done'||s==='failed'));
});

test('a good Open Library answer is remembered while Google returns 429',async t=>{
 const net=network(t,[{body:eden}]),e=engine();
 e.search.update('remembered eden');await wait(t,150);
 assert.deepEqual(e.last(),{titles:['East of Eden'],state:'done'});
 for(let visit=0;visit<4;visit++){
  e.search.cancel();e.search.update('remembered eden');await wait(t,150);
  assert.deepEqual(e.last(),{titles:['East of Eden'],state:'done'});
 }
 assert.equal(net.count('ol'),1);assert.equal(net.count('google'),1);
});
test('an empty Open Library answer is asked again on the next visit',async t=>{
 const net=network(t,(_q,attempt)=>({body:attempt===1?{docs:[]}:eden})),e=engine();
 e.search.update('late eden');await wait(t,150);assert.equal(e.last().state,'done');
 e.search.cancel();e.search.update('late eden');await wait(t,150);
 assert.deepEqual(e.last().titles,['East of Eden']);assert.equal(net.count('ol'),2);
});
test('typing keeps one searching message, and one character claims nothing',()=>{
 const {document}=new JSDOM('<div></div>').window,box=document.querySelector('div')!;
 renderBookResults(box,[],'1','done');assert.equal(box.textContent,'');
 renderBookResults(box,[],'19','searching');const status=box.querySelector('[data-book-status]');
 assert.equal(box.textContent,searching);
 renderBookResults(box,[],'198','searching');assert.equal(box.querySelector('[data-book-status]'),status);
 renderBookResults(box,[],'198','failed');assert.ok(box.querySelector('[data-book-retry]'));
 renderBookResults(box,[],'1984','searching');assert.equal(box.querySelector('[data-book-retry]'),null);assert.equal(box.textContent,searching);
});
test('holding Return never repeats a search',async t=>{
 const dom=new JSDOM(`<form>${bookPicker('book')}</form>`),w=dom.window;
 const saved=['MutationObserver','Option','Event'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)] as const);
 for(const [key] of saved)Object.defineProperty(globalThis,key,{value:(w as any)[key],configurable:true,writable:true});
 cleanup=()=>{w.document.body.replaceChildren();for(const [key,old] of saved)old?Object.defineProperty(globalThis,key,old):delete (globalThis as any)[key];};
 const net=network(t,[{status:503}]);data.books=[];bindBookPickers(w.document.body);
 const input=w.document.querySelector<HTMLInputElement>('[data-book-query]')!;input.value='held return';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 for(let i=0;i<60;i++){const e=new w.KeyboardEvent('keydown',{key:'Enter',repeat:true,bubbles:true,cancelable:true});input.dispatchEvent(e);assert.ok(e.defaultPrevented);await wait(t,50);}
 assert.equal(net.count('ol'),2);assert.equal(net.count('google'),1);
});
