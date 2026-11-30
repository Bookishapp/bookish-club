import { appAsset } from './paths.ts';
import { validateFeed, emptyCommunity } from './domain.ts';
import type { Club, Book, Community } from './domain.ts';
import { readStore, writeStore, remoteJSON } from './native.ts';
export const data: {clubs:Club[];books:Book[];community:Community;updated:string|null;discovery:'loading'|'ready'|'unavailable'} = {clubs:[],books:[],community:emptyCommunity(),updated:null,discovery:'loading'};
const selectedBooks=new Map<string,Book>();
export async function rememberBook(book:Book){
 const external=/^(OL\d+W|manual-[0-9a-f-]{36})$/.test(book.id),index=data.books.findIndex(b=>b.id===book.id);
 if(index<0)data.books.push(book);else if(external)data.books[index]=book;
 if(!external)return;
 selectedBooks.set(book.id,book);
 try{await writeStore('selectedBooks',[...selectedBooks.values()]);}catch{/* Shared club storage remains authoritative. */}
}
export function serverBook(value:any):Book{
 return validateFeed('books',[{id:value.id,t:value.title,a:value.authors?.join(', ')||'Unknown author',p:value.pages,year:value.first_year,ol:value.ol_work_id,c:value.cover_id,m:value.moods,s:value.series_key?[value.series_key,value.series_pos]:undefined}])[0];
}
export async function loadData() {
 data.books=validateFeed('books',await (await fetch(appAsset('data/books.json'))).json());
 const saved=await readStore<unknown>('selectedBooks',[]);
 if(Array.isArray(saved))for(const value of saved){try{await rememberBook(validateFeed('books',[value])[0]);}catch{/* Ignore a damaged local entry. */}}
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
