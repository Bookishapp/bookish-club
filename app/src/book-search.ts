import type { Book } from './domain.ts';
const normalized=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const identity=(b:Book)=>`${normalized(b.t)}\u0000${normalized(b.a)}`;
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
export type BookRequest=(url:string,signal:AbortSignal)=>Promise<unknown>;
const request:BookRequest=async(url,signal)=>{const r=await fetch(url,{signal});if(!r.ok)throw Error('search');return r.json();};
export async function searchBooks(books:Book[],query:string,fetchJSON:BookRequest=request,signal?:AbortSignal,timeout=5000):Promise<Book[]>{
 const q=query.trim();if(q.length<2)return mergeBookResults(books,[],q);
 const controller=new AbortController();const cancel=()=>controller.abort();signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const params=new URLSearchParams({q,fields:'key,title,author_name,cover_i,number_of_pages_median,first_publish_year',limit:'10'});
  const stopped=new Promise<never>((_,reject)=>{controller.signal.addEventListener('abort',()=>reject(Error('search stopped')),{once:true});if(controller.signal.aborted)reject(Error('search stopped'));});
  timer=setTimeout(cancel,timeout);
  const response=await Promise.race([fetchJSON(`https://openlibrary.org/search.json?${params}`,controller.signal),stopped]);
  return mergeBookResults(books,openLibraryBooks(response),q);
 }catch{return mergeBookResults(books,[],q);}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
}
export function createBookSearch(books:()=>Book[],display:(books:Book[])=>void,fetchJSON?:BookRequest){
 let timer:ReturnType<typeof setTimeout>|undefined,active:AbortController|undefined,generation=0;
 const cancel=()=>{generation++;clearTimeout(timer);active?.abort();};
 return {cancel,update(query:string){cancel();const version=generation;display(mergeBookResults(books(),[],query));if(query.trim().length<2)return;
  timer=setTimeout(async()=>{active=new AbortController();const found=await searchBooks(books(),query,fetchJSON,active.signal);if(version===generation)display(found);},300);
 }};
}
