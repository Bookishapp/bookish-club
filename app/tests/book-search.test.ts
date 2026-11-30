import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeBookResults, openLibraryBooks, manualBook, searchBooks, createBookSearch } from '../src/book-search.ts';
import { validateFeed, emptyCommunity } from '../src/domain.ts';
import { rank, why } from '../src/recommend.ts';
const curated={id:'eden',t:'East of Eden',a:'John Steinbeck',p:601,ol:'OL123W',c:123,m:['fight']};
const live={id:'OL456W',t:'East of Eden: A Study',a:'Another Writer',p:null,ol:'OL456W',c:null,m:[]};
test('matching curated books lead live results, retaining curated metadata',()=>{
 assert.deepEqual(mergeBookResults([curated],[live],'east of eden'),[curated,live]);
 assert.deepEqual(mergeBookResults([curated],[live],'unmatched'),[live]);
});
test('dedupe uses work keys and normalized title plus author, without hiding distinct authors',()=>{
 const sameWork={...curated,id:'OL123W',m:[]};
 const sameTitle={...curated,id:'OL789W',ol:'OL789W',t:' EAST  OF EDEN ',a:'JOHN STEINBECK'};
 assert.deepEqual(mergeBookResults([curated],[sameWork,sameTitle,live,live],'eden'),[curated,live]);
});
test('Open Library metadata maps work keys, optional fields, and rejects malformed records',()=>{
 assert.deepEqual(openLibraryBooks({docs:[{key:'/works/OL456W',title:'East of Eden: A Study',author_name:['Another Writer']},
 {key:'OL123W',title:'East of Eden',author_name:['John Steinbeck'],number_of_pages_median:601,first_publish_year:1952,cover_i:123},
 {key:'/books/OL1M',title:'Wrong type'},{key:'OL2W',title:'Missing author'},null]}),[live,{...curated,id:'OL123W',m:[],year:1952}]);
 assert.deepEqual(openLibraryBooks({docs:'broken'}),[]);
});
test('manual fallback requires title and author and creates a valid metadata-free book',()=>{
 const b=manualBook('  An Unlisted Book  ',' A Reader ');
 assert.equal(b.t,'An Unlisted Book');assert.equal(b.a,'A Reader');assert.match(b.id,/^manual-[0-9a-f-]{36}$/);
 assert.deepEqual(validateFeed('books',[b]),[b]);
 for(const [title,author] of [['','A'],['A',' '],['A'.repeat(501),'B']])assert.throws(()=>manualBook(title,author));
 const taste={moods:['fight'],length:null,loved:b.id};
 assert.doesNotThrow(()=>why(rank([b,curated],emptyCommunity(),taste)[0],taste));
});
test('books without mood or series metadata are safe in recommendations and feed parsing',()=>{
 const b={id:'OL999W',t:'Another Story',a:'Reader',p:null,ol:'OL999W',c:null};
 assert.deepEqual(validateFeed('books',[b])[0].m,[]);
 assert.doesNotThrow(()=>why(rank([b,curated] as any,emptyCommunity(),{moods:['cry'],length:null,loved:curated.id})[0],{moods:[],length:null,loved:null}));
});
test('offline, HTTP, malformed, and timed out searches quietly retain curated matches',async()=>{
 for(const request of [async()=>{throw Error('offline');},async()=>({docs:null}),()=>new Promise<never>(()=>{})]){
  assert.deepEqual(await searchBooks([curated],'eden',request,undefined,10),[curated]);
 }
});
test('search uses the limited metadata API and maps live titles after curated matches',async()=>{
 const results=await searchBooks([curated],'eden',async(url)=>{
  const u=new URL(url);assert.equal(u.origin,'https://openlibrary.org');assert.equal(u.pathname,'/search.json');
  assert.equal(u.searchParams.get('q'),'eden');assert.equal(u.searchParams.get('limit'),'10');
  assert.equal(u.searchParams.get('fields'),'key,title,author_name,cover_i,number_of_pages_median,first_publish_year');
  return {docs:[{key:'/works/OL456W',title:'East of Eden: A Study',author_name:['Another Writer']}]};
 });
 assert.deepEqual(results,[curated,live]);
});
test('debounce coalesces typing and discards stale responses after a newer query',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const shown:any[]=[],requests:{url:string;resolve:(value:unknown)=>void}[]=[];
 const search=createBookSearch(()=>[curated],books=>shown.push(books),(url)=>new Promise(resolve=>requests.push({url,resolve})));
 search.update('ea');t.mock.timers.tick(200);search.update('east');t.mock.timers.tick(299);assert.equal(requests.length,0);
 t.mock.timers.tick(1);assert.equal(requests.length,1);
 search.update('other');t.mock.timers.tick(300);assert.equal(requests.length,2);
 requests[1].resolve({docs:[{key:'OL456W',title:'East of Eden: A Study',author_name:['Another Writer']}]});
 await new Promise<void>(resolve=>setImmediate(resolve));assert.deepEqual(shown.at(-1),[live]);
 requests[0].resolve({docs:[{key:'OL123W',title:'East of Eden',author_name:['John Steinbeck']}]});
 await new Promise<void>(resolve=>setImmediate(resolve));assert.deepEqual(shown.at(-1),[live]);search.cancel();
});
