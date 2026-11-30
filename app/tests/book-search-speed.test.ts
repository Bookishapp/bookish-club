import test from 'node:test';
import assert from 'node:assert/strict';
import { createBookSearch, mergeBookResults, searchBooks } from '../src/book-search.ts';
import { validateFeed } from '../src/domain.ts';
import type { Book } from '../src/domain.ts';
const curated:Book={id:'fourth-wing',t:'Fourth Wing',a:'Rebecca Yarros',p:500,ol:'OL1W',c:1,m:[]};
const ol={docs:[{key:'/works/OL23166W',title:'East of Eden',author_name:['John Steinbeck','A Contributor'],first_publish_year:1952,cover_i:123}]};
const google={items:[{id:'volume-eden',volumeInfo:{title:'East of Eden',authors:['John Steinbeck'],publishedDate:'1952-09-19',pageCount:601,imageLinks:{thumbnail:'http://books.google.com/books/content?id=volume-eden&printsec=frontcover'}}},{id:'volume-other',volumeInfo:{title:'Another Story',authors:['Another Writer']}}]};
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
function pending(){const requests:{url:URL;signal:AbortSignal;resolve:(value:unknown)=>void}[]=[];return {requests,request:(url:string,signal:AbortSignal)=>new Promise(resolve=>requests.push({url:new URL(url),signal,resolve}))};}

test('single keystroke shows curated choices synchronously and both APIs start within 150 ms',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {requests,request}=pending(),shown:Book[][]=[];
 const search=createBookSearch(()=>[curated],books=>shown.push(books),request);
 search.update('f');assert.deepEqual(shown.at(-1),[curated]);
 search.update('east');t.mock.timers.tick(100);search.update('east of eden');t.mock.timers.tick(149);assert.equal(requests.length,0);
 t.mock.timers.tick(1);assert.equal(requests.length,2);
 assert.deepEqual(requests.map(r=>r.url.host).sort(),['openlibrary.org','www.googleapis.com']);
 for(const {url} of requests){assert.equal(url.searchParams.get('q'),'east of eden');assert.equal(url.searchParams.get(url.host==='openlibrary.org'?'limit':'maxResults'),'10');assert.ok(url.searchParams.get('fields'));}
 search.cancel();await flush();
});

test('Google can paint first, and late Open Library duplicates leave the first rows in place',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {requests,request}=pending(),shown:Book[][]=[];
 const search=createBookSearch(()=>[],books=>shown.push(books),request);search.update('east of eden');t.mock.timers.tick(150);
 const g=requests.find(r=>r.url.host==='www.googleapis.com');assert.ok(g,'Google Books runs alongside Open Library');g.resolve(google);await flush();
 const first=shown.at(-1)!;assert.deepEqual(first.map(b=>b.t),['East of Eden','Another Story']);
 assert.match(first[0].id,/^manual-[0-9a-f-]{36}$/);assert.equal(first[0].year,1952);assert.equal(first[0].p,601);
 assert.equal(first[0].cover,'https://books.google.com/books/content?id=volume-eden&printsec=frontcover');
 assert.deepEqual(validateFeed('books',first),first);
 requests.find(r=>r.url.host==='openlibrary.org')!.resolve(ol);await flush();
 assert.deepEqual(shown.at(-1),first);search.cancel();
});

test('Open Library can paint first and the other provider appends only new titles',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {requests,request}=pending(),shown:Book[][]=[];
 const search=createBookSearch(()=>[],books=>shown.push(books),request);search.update('eden');t.mock.timers.tick(150);
 requests.find(r=>r.url.host==='openlibrary.org')!.resolve(ol);await flush();assert.equal(shown.at(-1)?.[0]?.id,'OL23166W');
 const g=requests.find(r=>r.url.host==='www.googleapis.com');assert.ok(g);g.resolve(google);await flush();
 assert.deepEqual(shown.at(-1)?.map(b=>b.t),['East of Eden','Another Story']);assert.equal(shown.at(-1)?.[0]?.id,'OL23166W');search.cancel();
});

test('new queries abort both old requests and stale responses cannot paint or populate the cache',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {requests,request}=pending(),shown:Book[][]=[];
 const search=createBookSearch(()=>[curated],books=>shown.push(books),request);search.update('eden');t.mock.timers.tick(150);
 search.update('fourth');assert.ok(requests.every(r=>r.signal.aborted));t.mock.timers.tick(150);
 for(const r of requests.slice(0,2))r.resolve(ol);await flush();assert.deepEqual(shown.at(-1),[curated]);
 search.cancel();await flush();
});

test('successful query results are cached across pickers with no debounce or network on revisit',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {requests,request}=pending(),shown:Book[][]=[];
 const search=createBookSearch(()=>[],books=>shown.push(books),request);search.update('eden');t.mock.timers.tick(150);
 for(const r of requests)r.resolve(r.url.host==='openlibrary.org'?ol:google);await flush();const first=shown.at(-1)!;
 search.update('other');search.update(' EDEN ');assert.deepEqual(shown.at(-1),first);t.mock.timers.tick(150);assert.equal(requests.length,2);
 search.cancel();const second=createBookSearch(()=>[],books=>shown.push(books),request);second.update('eden');assert.deepEqual(shown.at(-1),first);t.mock.timers.tick(150);assert.equal(requests.length,2);second.cancel();
});

test('one unavailable API does not block the other, and failed queries can retry',async()=>{
 const found=await searchBooks([],'eden',async url=>{if(url.includes('openlibrary.org'))throw Error('offline');return google;});
 assert.deepEqual(found.map(b=>b.t),['East of Eden','Another Story']);
});

test('dedupe compares normalized titles and first authors across providers',()=>{
 const duplicate={...curated,id:'OL2W',ol:'OL2W',t:' FOURTH  WING ',a:'REBECCA YARROS, Contributor'};
 assert.deepEqual(mergeBookResults([curated],[duplicate],'fourth'),[curated]);
});

test('editing only query case or spacing keeps visible choices usable while the second source is pending',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {requests,request}=pending(),shown:Book[][]=[];
 const search=createBookSearch(()=>[],books=>shown.push(books),request);search.update('eden');t.mock.timers.tick(150);
 requests.find(r=>r.url.host==='openlibrary.org')!.resolve(ol);await flush();const first=shown.at(-1);
 search.update(' EDEN ');assert.deepEqual(shown.at(-1),first);assert.ok(requests.every(r=>!r.signal.aborted));t.mock.timers.tick(150);assert.equal(requests.length,2);search.cancel();await flush();
});

test('a row seen before selection stays cached if the slower provider is cancelled',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const {requests,request}=pending(),shown:Book[][]=[];
 const search=createBookSearch(()=>[],books=>shown.push(books),request);search.update('eden');t.mock.timers.tick(150);
 requests.find(r=>r.url.host==='openlibrary.org')!.resolve(ol);await flush();const first=shown.at(-1);search.cancel();await flush();
 const second=createBookSearch(()=>[],books=>shown.push(books),request);second.update('eden');assert.deepEqual(shown.at(-1),first);
 t.mock.timers.tick(150);for(const r of requests.slice(2))r.resolve(r.url.host==='openlibrary.org'?ol:google);await flush();
 assert.deepEqual(shown.at(-1)?.map(b=>b.t),['East of Eden','Another Story']);second.cancel();
});

test('an entirely failed query is retried when revisited',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let available=false;const shown:Book[][]=[];
 const search=createBookSearch(()=>[],books=>shown.push(books),async()=>{if(!available)throw Error('offline');return ol;});
 search.update('eden');t.mock.timers.tick(150);await flush();search.update('other');available=true;search.update('eden');t.mock.timers.tick(150);await flush();assert.equal(shown.at(-1)?.[0]?.t,'East of Eden');search.cancel();
});

test('Google metadata rejects missing authors and untrusted covers without losing usable titles',async()=>{
 const found=await searchBooks([],'eden',async url=>url.includes('openlibrary')?{docs:[]}:{items:[null,{volumeInfo:{title:'No author'}},{volumeInfo:{title:'East of Eden',authors:['John Steinbeck'],imageLinks:{thumbnail:'https://attacker.example/cover.jpg'}}},{volumeInfo:{title:'Another Story',authors:['Reader'],imageLinks:{thumbnail:'javascript:alert(1)'}}}]});
 assert.deepEqual(found.map(b=>b.t),['East of Eden','Another Story']);assert.ok(found.every(b=>!b.cover));assert.deepEqual(validateFeed('books',found),found);
});
