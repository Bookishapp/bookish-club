import test from 'node:test';
import assert from 'node:assert/strict';
import * as cache from '../src/data.ts';
const {data,rememberBook,serverBook,findBook,clearSelectedBooks,loadData}=cache;
import { rank, picks } from '../src/recommend.ts';
import { emptyCommunity } from '../src/domain.ts';
import { readStore } from '../src/native.ts';
const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value)},configurable:true});
const curated={id:'yellowface',t:'Yellowface',a:'R. F. Kuang',p:336,ol:'OL123W',c:123,m:['fight']};
const outside={id:'OL222W',t:'Local title',a:'Local author',p:null,ol:'OL222W',c:null,m:[]};

test('shared metadata renders without becoming catalog or persisted selection data',async()=>{
 await clearSelectedBooks();data.books=[curated];
 await rememberBook(outside);
 await rememberBook(serverBook({id:'OL222W',title:'Shared canonical title',authors:['Shared author'],pages:250,ol_work_id:'OL222W',cover_id:98765}),false);
 assert.deepEqual(data.books,[curated]);assert.equal(findBook('OL222W')?.t,'Shared canonical title');
 assert.equal(findBook('OL222W')?.c,98765);assert.equal((await readStore<any[]>('selectedBooks',[]))[0].t,'Local title');
 await rememberBook({...curated,t:'Changed title'});assert.equal(findBook('yellowface'),curated);
 const t={moods:[],length:null,loved:null};
 assert.deepEqual(rank([outside,curated],emptyCommunity(),t).map(r=>r.b.id),['yellowface']);
 assert.deepEqual(picks([outside,curated],t,[{b:outside,score:100,tasteS:1,lovedS:1,sequel:false},...rank(data.books,emptyCommunity(),t)]).map(r=>r.b.id),['yellowface']);
});
test('selection cache drops oldest entries, purges memory and disk, and keeps catalog metadata',async()=>{
 await clearSelectedBooks();data.books=[curated];
 for(let i=1;i<=201;i++)await rememberBook({...outside,id:`OL${i}W`,ol:`OL${i}W`});
 assert.equal((await readStore<any[]>('selectedBooks',[])).length,200);assert.equal(findBook('OL1W'),undefined);assert.ok(findBook('OL201W'));
 await clearSelectedBooks();assert.equal(findBook('OL201W'),undefined);assert.deepEqual(await readStore('selectedBooks',[]),[]);assert.equal(findBook('yellowface'),curated);
});
test('reload caps saved metadata and never puts it back in the persisted feed',async()=>{
 storage.set('bookish.selectedBooksVersion','1');
 storage.set('bookish.selectedBooks',JSON.stringify(Array.from({length:205},(_,i)=>({...outside,id:`OL${i+1}W`,ol:`OL${i+1}W`}))));
 const original=globalThis.fetch;
 globalThis.fetch=async(url:any)=>({ok:true,json:async()=>String(url).includes('books.json')?[curated]:String(url).includes('directory')?{clubs:[]}:emptyCommunity()}) as Response;
 try{await loadData();assert.deepEqual(data.books,[curated]);assert.equal(findBook('OL1W'),undefined);assert.ok(findBook('OL205W'));assert.deepEqual(await readStore('feed',{}),{books:[curated]});assert.equal((await readStore<any[]>('selectedBooks',[])).length,200);}finally{globalThis.fetch=original;await clearSelectedBooks();}
});

test('legacy selection snapshots retain only an explicitly saved personal taste pick',async()=>{
 await clearSelectedBooks();storage.delete('bookish.selectedBooksVersion');
 storage.set('bookish.selectedBooks',JSON.stringify([outside,{...outside,id:'OL333W',ol:'OL333W',t:'Private club vote'}]));
 storage.set('bookish.taste',JSON.stringify({loved:'OL222W'}));
 const original=globalThis.fetch;
 globalThis.fetch=async(url:any)=>({ok:true,json:async()=>String(url).includes('books.json')?[curated]:String(url).includes('directory')?{clubs:[]}:emptyCommunity()}) as Response;
 try{await loadData();assert.equal(findBook('OL333W'),undefined);assert.equal(findBook('OL222W')?.t,'Local title');assert.equal((await readStore<any[]>('selectedBooks',[])).length,1);}finally{globalThis.fetch=original;await clearSelectedBooks();}
});
