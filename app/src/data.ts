import { appAsset } from './paths.ts';
import { validateFeed, emptyCommunity } from './domain.ts';
import type { Club, Book, Community } from './domain.ts';
import { readStore, writeStore, remoteJSON } from './native.ts';
export const data: {clubs:Club[];books:Book[];community:Community;updated:string|null;discovery:'loading'|'ready'|'unavailable'} = {clubs:[],books:[],community:emptyCommunity(),updated:null,discovery:'loading'};
// Catalog books alone feed discovery and recommendation rankings.
const selectedBooks=new Map<string,Book>(),clubBooks=new Map<string,Book>();
const cacheLimit=200;
let cacheGeneration=0,cacheWrite=Promise.resolve();
export const isCatalogBookId=(id:string)=>!/^(OL[0-9]+W|manual-)/.test(id);
export const findBook=(id:string)=>data.books.find(b=>b.id===id)||clubBooks.get(id)||selectedBooks.get(id);
export const pickerBooks=()=>[...data.books,...selectedBooks.values()];
function storeSelections(){
 const snapshot=[...selectedBooks.values()];
 cacheWrite=cacheWrite.then(async()=>{await writeStore('selectedBooks',snapshot);await writeStore('selectedBooksVersion',1);}).catch(()=>{/* Shared club storage remains authoritative. */});
 return cacheWrite;
}
export async function rememberBook(book:Book,persist=true){
 if(isCatalogBookId(book.id)||data.books.some(b=>b.id===book.id))return;
 const cache=persist?selectedBooks:clubBooks;
 cache.delete(book.id);cache.set(book.id,book);
 while(cache.size>cacheLimit)cache.delete(cache.keys().next().value!);
 if(persist)await storeSelections();
}
export function clearSelectedBooks(){
 cacheGeneration++;selectedBooks.clear();clubBooks.clear();
 return storeSelections();
}
export function serverBook(value:any):Book{
 return validateFeed('books',[{id:value.id,t:value.title,a:value.authors?.join(', ')||'Unknown author',p:value.pages,year:value.first_year,ol:value.ol_work_id,c:value.cover_id,m:value.moods,s:value.series_key?[value.series_key,value.series_pos]:undefined}])[0];
}
export async function loadData() {
 data.books=validateFeed('books',await (await fetch(appAsset('data/books.json'))).json());
 const current=cacheGeneration;
 const [saved,version,taste]=await Promise.all([readStore<unknown>('selectedBooks',[]),readStore('selectedBooksVersion',0),readStore<{loved?:string}>('taste',{})]);
 if(current===cacheGeneration){
  selectedBooks.clear();clubBooks.clear();
  if(Array.isArray(saved))for(const value of saved.slice(-cacheLimit)){try{
   const book=validateFeed('books',[value])[0];
   // Earlier releases mixed private club titles into this cache. Retain only an explicit personal pick.
   if(!isCatalogBookId(book.id)&&(version===1||book.id===taste?.loved))selectedBooks.set(book.id,book);
  }catch{/* Ignore a damaged local entry. */}}
  await storeSelections();
 }
 data.clubs=[];data.community=emptyCommunity();
 // Purge previous releases' persisted club snapshots before rendering anything.
 await writeStore('feed',{books:data.books});
 await refreshData();
}
let generation=0;
export async function refreshData() {
 const current=++generation;data.clubs=[];data.community=emptyCommunity();data.discovery='loading';
 let success=0,loadedClubs=false;
 await Promise.allSettled((['clubs','community'] as const).map(async key=>{
  const url=`https://tkrsrnlasinmlftkcufi.supabase.co/functions/v1/${key==='clubs'?'bookish-directory':'bookish-community'}?fresh=${Date.now()}`;
  const r=await remoteJSON(url);if(current!==generation||!r.ok)throw new Error('refresh');
  if(key==='clubs'){data.clubs=validateFeed('clubs',r.data.clubs);loadedClubs=true;}
  else data.community=validateFeed('community',r.data);
  success++;
 }));
 if(current!==generation)return false;
 if(success)data.updated=new Date().toISOString();
 data.discovery=loadedClubs?'ready':'unavailable';
 return loadedClubs;
}
export function clearDiscovery(){generation++;data.clubs=[];data.community=emptyCommunity();data.discovery='loading';}
