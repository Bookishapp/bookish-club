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
const request:BookRequest=async(url,signal)=>{const r=await fetch(url,{signal});if(!r.ok)throw Error('search');return r.json();};
export async function searchBooks(books:Book[],query:string,fetchJSON:BookRequest=request,signal?:AbortSignal,timeout=5000,display?:(books:Book[])=>void,initial:Book[]=[],onComplete?:()=>void):Promise<Book[]>{
 const q=query.trim();if(q.length<2||signal?.aborted)return mergeBookResults(books,[],q);
 const controller=new AbortController();const cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});
 const ol=new URLSearchParams({q,fields:'key,title,author_name,cover_i,number_of_pages_median,first_publish_year',limit:'10'});
 const google=new URLSearchParams({q,maxResults:'10',fields:'items(volumeInfo(title,authors,publishedDate,pageCount,imageLinks(thumbnail,smallThumbnail)))'});
 let live:Book[]=initial,validSources=0,newHits=0;
 const timer=setTimeout(cancel,timeout);
 let stop:()=>void=()=>{};
 const stopped=new Promise<void>(resolve=>{stop=resolve;controller.signal.addEventListener('abort',stop,{once:true});});
 try{
  await Promise.race([Promise.allSettled([
   {url:`https://openlibrary.org/search.json?${ol}`,parse:openLibraryBooks,field:'docs'},
   {url:`https://www.googleapis.com/books/v1/volumes?${google}`,parse:googleBooks,field:'items'},
  ].map(async({url,parse,field})=>{
   const response=await fetchJSON(url,controller.signal);
   if(controller.signal.aborted)return;
   const hits=parse(response);
   const rows=(response as Record<string,unknown>)?.[field];
   if(Array.isArray(rows)&&(rows.length===0||hits.length>0))validSources++;
   newHits+=hits.length;
   live=mergeBookResults([], [...live,...hits],q);
   display?.(mergeBookResults(books,live,q));
  })),stopped]);
  // A partial list can paint immediately, but must not block a retry.
  if(!controller.signal.aborted&&validSources===2&&newHits>0)onComplete?.();
  return mergeBookResults(books,live,q);
 }finally{clearTimeout(timer);controller.signal.removeEventListener('abort',stop);signal?.removeEventListener('abort',cancel);}
}
// Share lookups across picker instances, including rows seen before selection.
type CachedSearch={books:Book[];complete:boolean};
const caches=new WeakMap<BookRequest,Map<string,CachedSearch>>();
export function createBookSearch(books:()=>Book[],display:(books:Book[])=>void,fetchJSON:BookRequest=request){
 let timer:ReturnType<typeof setTimeout>|undefined,active:AbortController|undefined,generation=0,currentQuery:string|undefined;
 let cache=caches.get(fetchJSON);if(!cache){cache=new Map();caches.set(fetchJSON,cache);}
 const cancel=()=>{generation++;currentQuery=undefined;clearTimeout(timer);active?.abort();};
 return {cancel,update(query:string){
  const key=normalized(query);if(key===currentQuery)return;
  cancel();currentQuery=key;const version=generation,cached=cache.get(key);
  display(mergeBookResults(books(),cached?.books||[],query));
  if(query.trim().length<2||cached?.complete)return;
  timer=setTimeout(async()=>{
   const controller=new AbortController();active=controller;
   let found:Book[]|undefined=cached?.books;
   await searchBooks(books(),query,fetchJSON,controller.signal,5000,results=>{
    if(version!==generation||controller.signal.aborted)return;
    found=results;cache.set(key,{books:results,complete:false});
    if(cache.size>100)cache.delete(cache.keys().next().value!);display(results);
   },cached?.books,()=>{
    if(version===generation&&!controller.signal.aborted&&found)cache.set(key,{books:found,complete:true});
   });
   if(version===generation&&!cache.get(key)?.complete)currentQuery=undefined;
  },150);
 }};
}
