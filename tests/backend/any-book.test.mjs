import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,host,reader,outside} from './helpers/tea-db.mjs';
let f;before(async()=>{f=await fixture();});after(()=>f?.db.close());
const book={id:'OL123456W',t:'East of Eden',a:'John Steinbeck',p:601,year:1952,ol:'OL123456W',c:123};
const save=(user,b=book)=>f.rpc(user,'bookish_register_book',[f.club,b]);
test('outside metadata persists through current reads, reloads, and another member’s library',async()=>{
 assert.equal(await save(host),book.id);
 await f.rpc(host,'bookish_finish_book',[f.club,'fourth-wing']);
 await f.rpc(host,'bookish_set_current_book',[f.club,book.id]);
 const home=await f.rpc(reader,'bookish_club_home',[f.club]);
 assert.equal(home.current_book.title,'East of Eden');assert.deepEqual(home.current_book.authors,['John Steinbeck']);
 assert.equal(home.current_book.pages,601);assert.deepEqual(home.current_book.moods,[]);
 const shelf=await f.rpc(reader,'bookish_library',[f.club]);assert.equal(shelf.books[0].book.title,'East of Eden');
 assert.equal(await save(host,{...book,t:'Replacement title'}),book.id);
 assert.equal((await f.rpc(reader,'bookish_club_home',[f.club])).current_book.title,'East of Eden');
 const seeded=(await f.q("select ol_work_id from public.bookish_books where id='fourth-wing'"))[0].ol_work_id;
 assert.equal(await save(host,{...book,id:seeded,ol:seeded}),'fourth-wing');
});
test('title and author fallback persists as a vote option and can become the winning read',async()=>{
 const manual={id:'manual-12345678-1234-4234-8234-123456789abc',t:'Our Local Story',a:'Local Author',p:null,ol:null,c:null};
 assert.equal(await save(host,manual),manual.id);
 const vote=await f.rpc(host,'bookish_open_vote',[f.club,new Date(Date.now()+3600000).toISOString(),[manual.id,book.id],false]);
 const options=(await f.rpc(reader,'bookish_club_home',[f.club])).votes.find(v=>v.id===vote).options;
 const option=options.find(o=>o.book_id===manual.id);assert.ok(option);
 await f.rpc(reader,'bookish_cast_ballot',[vote,option.id,'app']);
 await f.rpc(host,'bookish_finish_book',[f.club,book.id]);
 await f.rpc(host,'bookish_close_vote',[vote,option.id]);
 assert.equal((await f.rpc(reader,'bookish_club_home',[f.club])).current_book.title,'Our Local Story');
});
test('registration rejects non-hosts, invalid metadata, and direct writes',async()=>{
 for(const user of [reader,outside])await assert.rejects(save(user),/host|club|access/i);
 for(const b of [{...book,id:'fourth-wing'},{...book,t:''},{...book,a:''},{...book,p:-2},{...book,ol:'OL999W'}])await assert.rejects(save(host,b),/book|title|author|page|metadata/i);
 await assert.rejects(f.as(host,"insert into public.bookish_books(id,title,authors) values('bad','Bad','{}')"),/permission/i);
 await f.db.exec('set role anon');try{await assert.rejects(f.q('select public.bookish_register_book($1,$2)',[f.club,book]),/permission/i);}finally{await f.db.exec('reset role');}
});
