import assert from 'node:assert/strict';
import test from 'node:test';
import {createBookSearch} from '../src/book-search.ts';
const result={docs:[{key:'/works/OL23166W',title:'East of Eden',author_name:['John Steinbeck'],first_publish_year:1952}]};
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
for (const state of ['empty','outage','stranded','invalid','bad shape','unrelated','hang','cancel','good','single']) {
 test('Second visit to the same title after '+state,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let retry=false,calls=0;
  const request=async(url:string,signal:AbortSignal)=>{
    calls++;
    if(retry||state==='good'||state==='single')return url.includes('openlibrary')?result:
     state==='single'?{items:[]}:{items:[{volumeInfo:{title:'East of Eden',authors:['John Steinbeck']}}]};
    if(url.includes('openlibrary')){
     if(state==='outage'||state==='unrelated'||state==='stranded')throw Error('source down');
     if(state==='hang'||state==='cancel')return new Promise(resolve=>signal.addEventListener('abort',()=>resolve(result)));
     if(state==='invalid')return {docs:[{title:'East of Eden'}]};
     if(state==='bad shape')return {error:true};
     return {docs:[]};
    }
    if(state==='stranded')throw Error('both down');
    return state==='unrelated'?{items:[{volumeInfo:{title:'Eden',authors:['Another author']}}]}:{items:[]};
  };
  let titles:string[]=[];
  const make=()=>createBookSearch(()=>[],rows=>{titles=rows.map(r=>r.t)},request);
  const a=make();
  a.update('east of eden');t.mock.timers.tick(150);await flush();
  if(state==='hang'){t.mock.timers.tick(5001);await flush()}
  a.cancel();await flush();
  const warm=['good','single'].includes(state);
  assert.equal(titles.includes('East of Eden'),warm);
  retry=true;
  const b=make();b.update(' East   of Eden ');
  if(state==='unrelated')assert.deepEqual(titles,['Eden']);
  t.mock.timers.tick(150);await flush();
  assert.equal(calls,warm?2:4);
  assert.equal(titles.filter(v=>v==='East of Eden').length,1);
  b.cancel();
 });
}

test('the same query can retry after a miss, never on a second press while pending',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let up=false,requests=0,hits=0;
 const a=createBookSearch(()=>[],rows=>{hits=rows.length},async url=>{
  requests++;
  if(url.includes('googleapis'))return {items:[]};
  if(!up)throw Error('down');
  return result;
 });
 a.update('East of Eden');t.mock.timers.tick(150);await flush();
 assert.equal(hits,0);assert.equal(requests,2);
 up=true;a.update('East of Eden');t.mock.timers.tick(100);a.update('East of Eden');t.mock.timers.tick(50);await flush();
 assert.equal(hits,1);assert.equal(requests,4);
 a.update('East of Eden');t.mock.timers.tick(150);await flush();
 assert.equal(requests,4);a.cancel();
});
