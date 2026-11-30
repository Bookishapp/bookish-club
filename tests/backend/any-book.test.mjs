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

test('manual reads require a referenced club membership while catalog reads remain available',async()=>{
 const g=await fixture();try{
  const manual={id:'manual-12345678-1234-4234-8234-000000000001',t:'Private club title',a:'Local author'};
  await g.rpc(host,'bookish_register_book',[g.club,manual]);
  const read=user=>g.as(user,'select id from public.bookish_books where id=$1',[manual.id]);
  assert.deepEqual(await read(host),[],'Unreferenced manual metadata is private');
  const vote=await g.rpc(host,'bookish_open_vote',[g.club,new Date(Date.now()+3600000).toISOString(),[manual.id,'fourth-wing'],false]);
  assert.equal((await read(reader)).length,1);assert.deepEqual(await read(outside),[]);
  assert.equal((await g.as(outside,"select id from public.bookish_books where id='fourth-wing'")).length,1);
  await g.q('delete from public.bookish_votes where id=$1',[vote]);assert.deepEqual(await read(reader),[]);
  await g.rpc(host,'bookish_finish_book',[g.club,'fourth-wing']);await g.rpc(host,'bookish_set_current_book',[g.club,manual.id]);
  assert.equal((await read(reader)).length,1);
  await g.rpc(host,'bookish_remove_member',[g.club,reader]);assert.deepEqual(await read(reader),[]);
 }finally{await g.db.close();}
});
test('registration allows only 50 new books per user per UTC day across clubs',async()=>{
 const g=await fixture();try{
  const second=await g.rpc(host,'bookish_create_club',['Second club','Austin','TX']);
  const metadata=i=>({id:i%2?`manual-12345678-1234-4234-8234-${String(i).padStart(12,'0')}`:`OL${800000+i}W`,ol:i%2?null:`OL${800000+i}W`,t:`Quota book ${i}`,a:'Author'});
  for(let i=0;i<50;i++)assert.equal(await g.rpc(host,'bookish_register_book',[i%2?second:g.club,metadata(i)]),metadata(i).id);
  assert.equal(await g.rpc(host,'bookish_register_book',[g.club,metadata(0)]),metadata(0).id,'Existing metadata does not consume quota');
  await assert.rejects(g.rpc(host,'bookish_register_book',[second,metadata(50)]),/50|daily|day|limit/i);
  assert.equal((await g.q('select count(*)::int n from public.bookish_books where id=$1',[metadata(50).id]))[0].n,0);
  const own=await g.rpc(outside,'bookish_create_club',['Other host','Austin','TX']);
  assert.equal(await g.rpc(outside,'bookish_register_book',[own,metadata(51)]),metadata(51).id);
  await g.q("update bookish_private.book_registration_daily set day=day-1 where user_id=$1",[host]);
  assert.equal(await g.rpc(host,'bookish_register_book',[g.club,metadata(50)]),metadata(50).id);
  await assert.rejects(g.as(host,'select * from bookish_private.book_registration_daily'),/permission/i);
 }finally{await g.db.close();}
});
