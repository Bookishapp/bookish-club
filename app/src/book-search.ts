import { googleBookCover } from './domain.ts';
import type { Book } from './domain.ts';
const normalized=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const identity=(b:Book)=>`${normalized(b.t)}\u0000${normalized(b.a.split(',')[0])}`;
export function mergeBookResults(books:Book[],live:Book[],query:string):Book[]{
 const q=normalized(query),out:Book[]=[],ids=new Set<string>(),works=new Set<string>(),titles=new Set<string>();
 const byWork=new Map(books.filter(b=>b.ol).map(b=>[b.ol,b])),byTitle=new Map(books.map(b=>[identity(b),b]));
 for(const candidate of [...books.filter(b=>normalized(`${b.t} ${b.a}`).includes(q)),...live]){
  const b=(candidate.ol&&byWork.get(candidate.ol))||byTitle.get(identity(candidate))||candidate;
  if(ids.has(b.id)||b.ol&&works.has(b.ol)||titles.has(identity(b)))continue;
  out.push(b);ids.add(b.id);if(b.ol)works.add(b.ol);titles.add(identity(b));
 }
 return out;
}
const positive=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?v:null;
export function openLibraryBooks(value:unknown):Book[]{
 const docs=(value as {docs?:unknown})?.docs;if(!Array.isArray(docs))return [];
 return docs.slice(0,10).flatMap(v=>{
  if(!v||typeof v!=='object')return [];
  const key=typeof v.key==='string'?v.key.replace(/^\/works\//,''):'';
  const authors=Array.isArray(v.author_name)?v.author_name.filter((a:unknown)=>typeof a==='string'&&a.trim()):[];
  if(!/^OL\d+W$/.test(key)||typeof v.title!=='string'||!v.title.trim()||!authors.length)return [];
  const year=positive(v.first_publish_year);
  return [{id:key,t:v.title.trim().slice(0,500),a:authors.join(', ').slice(0,500),p:positive(v.number_of_pages_median),ol:key,c:positive(v.cover_i),m:[],...(year?{year}:{})}];
 });
}
export function manualBook(title:string,author:string):Book{
 const t=title.trim(),a=author.trim();
 if(!t||!a||t.length>500||a.length>500)throw Error('Enter a title and an author, up to 500 characters each.');
 return {id:`manual-${crypto.randomUUID()}`,t,a,p:null,ol:null,c:null,m:[]};
}
export function googleBooks(value:unknown):Book[]{
 const items=(value as {items?:unknown})?.items;if(!Array.isArray(items))return [];
 return items.slice(0,10).flatMap(v=>{
  const info=v?.volumeInfo;
  if(!info||typeof info.title!=='string'||!info.title.trim()||info.title.length>500)return [];
  const authors=Array.isArray(info.authors)?info.authors.filter((a:unknown)=>typeof a==='string'&&a.trim()):[];
  if(!authors.length)return [];
  // The shared registration RPC already accepts title/author books without OL keys.
  const book=manualBook(info.title,authors.join(', ').slice(0,500));
  const year=typeof info.publishedDate==='string'?positive(Number(info.publishedDate.match(/^\d{4}/)?.[0])):null;
  const cover=googleBookCover(info.imageLinks?.thumbnail||info.imageLinks?.smallThumbnail);
  return [{...book,p:positive(info.pageCount),...(year?{year}:{}),...(cover?{cover}:{})}];
 });
}
export type BookRequest=(url:string,signal:AbortSignal)=>Promise<unknown>;
const request:BookRequest=async(url,signal)=>{const r=await fetch(url,{signal});if(!r.ok)throw Object.assign(Error('search'),{status:r.status});return r.json();};
export type SearchState='searching'|'done'|'failed';
const searchLimit=10000,retryDelay=600;
// A 4xx other than 429 will answer the same way again. Everything else may be a passing fault.
const canRetry=(error:unknown)=>{const status=(error as {status?:unknown}|null)?.status;return typeof status!=='number'||status===429||status<400||status>=500;};
const pause=(ms:number,signal:AbortSignal)=>new Promise<void>(resolve=>{
 const end=()=>{clearTimeout(timer);signal.removeEventListener('abort',end);resolve();};
 const timer=setTimeout(end,ms);signal.addEventListener('abort',end,{once:true});
});
// onState reports how the search ended, and whether only the wait before a retry is left. A cancelled search never ends.
export async function searchBooks(books:Book[],query:string,fetchJSON:BookRequest=request,signal?:AbortSignal,timeout=searchLimit,display?:(books:Book[])=>void,initial:Book[]=[],onComplete?:()=>void,onState?:(state:SearchState,waiting?:boolean)=>void):Promise<Book[]>{
 const q=query.trim();if(q.length<2||signal?.aborted)return mergeBookResults(books,[],q);
 const controller=new AbortController();const cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});
 const ol=new URLSearchParams({q,fields:'key,title,author_name,cover_i,number_of_pages_median,first_publish_year',limit:'10'});
 const google=new URLSearchParams({q,maxResults:'10',fields:'items(volumeInfo(title,authors,publishedDate,pageCount,imageLinks(thumbnail,smallThumbnail)))'});
 let live:Book[]=initial,validSources=0,newHits=0,openLibraryAnswered=false,openLibraryHits=0,waiting=false,googleSettled=false;
 const timer=setTimeout(cancel,timeout);
 let stop:()=>void=()=>{};
 const stopped=new Promise<void>(resolve=>{stop=resolve;controller.signal.addEventListener('abort',stop,{once:true});});
 const progress=()=>{if(!controller.signal.aborted)onState?.('searching',waiting&&googleSettled);};
 const openLibrary=async(url:string)=>{
  const read=async()=>{
   const response=await fetchJSON(url,controller.signal);
   if(!Array.isArray((response as {docs?:unknown}|null)?.docs))throw Error('search');
   return response;
  };
  try{return await read();}catch(error){
   if(controller.signal.aborted||!canRetry(error))throw error;
   waiting=true;progress();await pause(retryDelay,controller.signal);waiting=false;
   if(controller.signal.aborted)throw error;
   progress();return read();
  }
 };
 const googleOnce=(url:string)=>fetchJSON(url,controller.signal).finally(()=>{googleSettled=true;if(waiting)progress();});
 try{
  await Promise.race([Promise.allSettled([
   {url:`https://openlibrary.org/search.json?${ol}`,parse:openLibraryBooks,field:'docs',load:openLibrary},
   {url:`https://www.googleapis.com/books/v1/volumes?${google}`,parse:googleBooks,field:'items',load:googleOnce},
  ].map(async({url,parse,field,load})=>{
   const response=await load(url);
   if(controller.signal.aborted)return;
   if(field==='docs')openLibraryAnswered=true;
   const hits=parse(response);
   if(field==='docs')openLibraryHits=hits.length;
   const rows=(response as Record<string,unknown>)?.[field];
   if(Array.isArray(rows)&&(rows.length===0||hits.length>0))validSources++;
   newHits+=hits.length;
   live=mergeBookResults([], [...live,...hits],q);
   display?.(mergeBookResults(books,live,q));
  })),stopped]);
  // Open Library rows settle a search, since Google often refuses anonymous calls. Anything less must not block a retry.
  if(!signal?.aborted&&(openLibraryHits>0||!controller.signal.aborted&&validSources===2&&newHits>0))onComplete?.();
  if(!signal?.aborted)onState?.(openLibraryAnswered?'done':'failed');
  return mergeBookResults(books,live,q);
 }finally{clearTimeout(timer);controller.signal.removeEventListener('abort',stop);signal?.removeEventListener('abort',cancel);}
}
// Share lookups across picker instances, including rows seen before selection.
type CachedSearch={books:Book[];complete:boolean};
const caches=new WeakMap<BookRequest,Map<string,CachedSearch>>();
export function createBookSearch(books:()=>Book[],display:(books:Book[],state:SearchState)=>void,fetchJSON:BookRequest=request){
 let timer:ReturnType<typeof setTimeout>|undefined,active:AbortController|undefined,generation=0,currentQuery:string|undefined;
 let state:SearchState='done',waiting=false;
 let cache=caches.get(fetchJSON);if(!cache){cache=new Map();caches.set(fetchJSON,cache);}
 const cancel=()=>{generation++;currentQuery=undefined;state='done';waiting=false;clearTimeout(timer);active?.abort();};
 const update=(query:string)=>{
  // Return can start over during the wait before a retry, when no request is out.
  const key=normalized(query);if(key===currentQuery&&!waiting)return;
  cancel();currentQuery=key;const version=generation,cached=cache.get(key);
  const live=query.trim().length>=2&&!cached?.complete;
  state=live?'searching':'done';
  display(mergeBookResults(books(),cached?.books||[],query),state);
  if(!live||version!==generation)return;
  timer=setTimeout(async()=>{
   const controller=new AbortController();active=controller;
   let found:Book[]|undefined=cached?.books,ended:SearchState='failed';
   const results=await searchBooks(books(),query,fetchJSON,controller.signal,searchLimit,results=>{
    if(version!==generation||controller.signal.aborted)return;
    found=results;cache.set(key,{books:results,complete:false});
    if(cache.size>100)cache.delete(cache.keys().next().value!);display(results,'searching');
   },cached?.books,()=>{
    if(version===generation&&!controller.signal.aborted&&found)cache.set(key,{books:found,complete:true});
   },(next,paused=false)=>{ended=next;if(version===generation)waiting=paused;});
   if(version!==generation)return;
   if(!cache.get(key)?.complete)currentQuery=undefined;
   state=ended;display(results,state);
  },150);
 };
 // Try again reruns a finished query. Presses while one is running do nothing.
 return {cancel,update,retry(query:string){if(state==='searching')return;currentQuery=undefined;update(query);}};
}
