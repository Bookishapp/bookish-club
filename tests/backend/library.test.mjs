import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,host,reader,other,outside} from './helpers/tea-db.mjs';
let f;before(async()=>{f=await fixture();});after(()=>f?.db.close());
const library=u=>f.rpc(u,'bookish_library',[f.club]);
const rate=(u,hearts=4,take='',anonymous=true)=>f.rpc(u,'bookish_rate_book',[f.club,'fourth-wing',hearts,take,anonymous]);
test('ratings persist once per member and book, with an explicit attribution choice',async()=>{
 for(const hearts of [0,6,null])await assert.rejects(rate(reader,hearts),/heart|choose/i);
 await assert.rejects(rate(reader,4,'x',null),/attribution|anonymous|choose/i);
 await assert.rejects(rate(reader,4,'x'.repeat(281)),/280/i);
 await assert.rejects(rate(reader,4,'Email me at hello@example.com'),/personal|book/i);
 const row=await rate(reader,4,'A lovely book',true);assert.deepEqual(row.my_rating,{hearts:4,take:'A lovely book',anonymous:true});
 assert.equal((await library(reader)).books[0].my_rating.hearts,4);
 await rate(reader,5,'An updated thought',false);assert.equal((await library(reader)).books[0].my_rating.hearts,5);
 assert.equal((await f.q('select count(*)::int n from bookish_private.book_ratings where user_id=$1',[reader]))[0].n,1);
});
test('only members can use library APIs, anonymous and raw data access are denied',async()=>{
 for(const name of ['bookish_library','bookish_recommendations'])await assert.rejects(f.rpc(outside,name,[f.club]),/join|club|member/i);
 await assert.rejects(rate(outside),/join|club|member/i);
 await assert.rejects(f.rpc(reader,'bookish_rate_book',[f.club,'yellowface',4,'',true]),/club book/i);
 for(const u of [reader,host])await assert.rejects(f.as(u,'select * from bookish_private.book_ratings'),/permission/i);
 await f.db.exec('set role anon');try{await assert.rejects(f.q('select public.bookish_library($1)',[f.club]),/permission/i);}finally{await f.db.exec('reset role');}
});
test('shelf keeps current and historical books, returns only own score, and protects small aggregates',async()=>{
 let shelf=await library(host);assert.equal(shelf.books[0].mean_hearts,null);assert.equal(shelf.books[0].my_rating,null);assert.equal(shelf.books[0].favorite_take,null);
 await f.rpc(host,'bookish_finish_book',[f.club,'fourth-wing']);await f.rpc(host,'bookish_set_current_book',[f.club,'yellowface']);
 shelf=await library(host);assert.equal(shelf.books[0].book.id,'yellowface');const old=shelf.books.find(b=>b.book.id==='fourth-wing');assert.equal(old.status,'finished');assert.equal(old.favorite_take.body,'An updated thought');assert.equal(old.favorite_take.attribution,'Reader');
 const serialized=JSON.stringify(shelf);assert.ok(!serialized.includes(reader));assert.ok(!serialized.includes('user_id'));assert.ok(!serialized.includes('"hearts":5'));
 await rate(reader,4,'An anonymous thought',true);assert.equal((await library(host)).books.find(b=>b.book.id==='fourth-wing').favorite_take.attribution,'Anonymous');
});
test('blocked, banned, and departed members cannot surface shelf takes',async()=>{
 await f.rpc(host,'bookish_content_action',['member',reader,'block',null]);assert.equal((await library(host)).books.find(b=>b.book.id==='fourth-wing').favorite_take,null);
 await f.q('delete from bookish_private.actor_blocks');await f.q('delete from bookish_private.content_hides');
 await f.q('update bookish_profiles set banned_at=now() where id=$1',[reader]);assert.equal((await library(host)).books.find(b=>b.book.id==='fourth-wing').favorite_take,null);await assert.rejects(library(reader),/join|club/i);
 await f.q('update bookish_profiles set banned_at=null where id=$1',[reader]);await f.q('delete from bookish_members where club_id=$1 and user_id=$2',[f.club,reader]);assert.equal((await library(host)).books.find(b=>b.book.id==='fourth-wing').favorite_take,null);
 await f.q("insert into bookish_members(club_id,user_id) values($1,$2)",[f.club,reader]);
});
test('rating take safety actions stay scoped and support moderation without exposing authors',async()=>{
 const row=await rate(reader,4,'A shelf thought',true);const tid=row.favorite_take.id;
 await assert.rejects(f.rpc(outside,'bookish_rating_action',[tid,'block',null]),/join|club|member/i);
 await f.rpc(host,'bookish_rating_action',[tid,'report','Please review this take']);
 assert.equal((await library(host)).books.find(b=>b.book.id==='fourth-wing').favorite_take,null);
 let report;await f.db.exec('set role service_role');try{report=(await f.q("select * from public.bookish_content_report_queue() where kind='rating'",[]))[0];}finally{await f.db.exec('reset role');}
 assert.ok(report);assert.ok(!JSON.stringify(report).includes(reader));
 await f.service('bookish_review_content',[report.id,'hide','Safety reviewer','Reviewed the reported shelf take.']);
 assert.equal((await library(other)).books.find(b=>b.book.id==='fourth-wing').favorite_take,null);
 // Updating a moderated take preserves its identity and cannot escape removal.
 await rate(reader,4,'An edited shelf thought',true);assert.equal((await library(other)).books.find(b=>b.book.id==='fourth-wing').favorite_take,null);
 await f.q("delete from bookish_private.content_removals where kind='rating'",[]);
 await f.q("delete from bookish_private.content_hides where kind='rating'",[]);
 await f.rpc(host,'bookish_rating_action',[tid,'block',null]);
 await rate(reader,5,'A later thought',true);assert.equal((await library(host)).books.find(b=>b.book.id==='fourth-wing').favorite_take,null);
 await f.q('delete from bookish_private.actor_blocks');await f.q("delete from bookish_private.content_hides where kind='rating'");
});
test('recommendations are honestly empty without established independent rating cohorts',async()=>{
 assert.deepEqual(await f.rpc(host,'bookish_recommendations',[f.club]),[]);
});
async function addReaders(club,prefix,count=5){
 const ids=[];for(let i=0;i<count;i++){const id=`${prefix}00000-0000-0000-0000-00000000000${i}`;ids.push(id);await f.q(`insert into auth.users(id,email,raw_app_meta_data) values($1,$2,'{"app":"bookish"}')`,[id,`${prefix}-${i}@example.test`]);await f.rpc(id,'bookish_accept_terms',['2026-10-15',true]);await f.q("insert into bookish_members(club_id,user_id,joined_at) values($1,$2,now()-interval '30 days')",[club,id]);}return ids;
}
test('recommendations use opted-in ratings from three independent established clubs, without identities',async()=>{
 const own=await addReaders(f.club,'920');for(const u of own)await rate(u,4);
 const summary=(await library(host)).books.find(b=>b.book.id==='fourth-wing');assert.equal(summary.rated_count,6);assert.equal(summary.mean_hearts,4.2);
 const clubs=[];for(const [i,prefix] of ['930','940','950'].entries()){
 const cid=crypto.randomUUID();clubs.push(cid);await f.q("insert into bookish_clubs(id,name,city,state,visibility) values($1,$2,'Austin','TX','open')",[cid,`Cohort ${i}`]);
 const ids=await addReaders(cid,prefix);await f.q("insert into bookish_club_books(club_id,book_id,status,finished_at) values($1,'fourth-wing','finished',current_date),($1,'yellowface','finished',current_date)",[cid]);
 for(const u of ids){await f.rpc(u,'bookish_rate_book',[cid,'fourth-wing',4,'',true]);await f.rpc(u,'bookish_rate_book',[cid,'yellowface',5,'',true]);}
 }
 // Our current/history books are excluded even if a cohort loves them.
 assert.deepEqual(await f.rpc(host,'bookish_recommendations',[f.club]),[]);
 await f.q("delete from bookish_club_books where club_id=$1 and book_id='yellowface'",[f.club]);
 const recs=await f.rpc(host,'bookish_recommendations',[f.club]);assert.equal(recs.length,1);assert.equal(recs[0].book.id,'yellowface');assert.equal(recs[0].mean_hearts,5);assert.equal(recs[0].clubs,3);assert.equal(recs[0].because_book.id,'fourth-wing');
 // Even strongly rated outside books must never enter recommendation results.
 for(const id of ['OL999777W','manual-12345678-1234-4234-8234-000000000077']){
  await f.q("insert into public.bookish_books(id,title,authors) values($1,'Outside favorite',array['Author'])",[id]);
  for(const cid of clubs){
   await f.q("insert into public.bookish_club_books(club_id,book_id,status,finished_at) values($1,$2,'finished',current_date)",[cid,id]);
   const members=await f.q('select user_id from public.bookish_members where club_id=$1',[cid]);
   for(const {user_id} of members)await f.rpc(user_id,'bookish_rate_book',[cid,id,5,'',true]);
  }
 }
 assert.deepEqual((await f.rpc(host,'bookish_recommendations',[f.club])).map(r=>r.book.id),['yellowface']);
 const serialized=JSON.stringify(recs);for(const id of [...clubs,...own])assert.ok(!serialized.includes(id));assert.ok(!serialized.includes('user_id'));
 // Removing one club from public sharing drops the aggregate below the floor.
 await f.q('update bookish_members set ratings_public=false where club_id=$1',[clubs[0]]);assert.deepEqual(await f.rpc(host,'bookish_recommendations',[f.club]),[]);
 await f.q('update bookish_members set ratings_public=true where club_id=$1',[clubs[0]]);
 // Shared membership cannot manufacture an independent club.
 await f.q('insert into bookish_members(club_id,user_id) values($1,$2)',[clubs[0],own[0]]);assert.deepEqual(await f.rpc(host,'bookish_recommendations',[f.club]),[]);
});
test('profile deletion cascades rating text and attribution data',async()=>{
 await f.q('delete from auth.users where id=$1',[reader]);assert.equal((await f.q('select count(*)::int n from bookish_private.book_ratings where user_id=$1',[reader]))[0].n,0);
});
test('blocking an anonymous rating cannot identify its author through named roster changes',async()=>{
 const g=await fixture();try{
  await g.rpc(host,'bookish_finish_book',[g.club,'fourth-wing']);
  const rating=await g.rpc(reader,'bookish_rate_book',[g.club,'fourth-wing',4,'An opaque thought',true]);
  await g.rpc(host,'bookish_set_current_book',[g.club,'iron-flame']);await g.rpc(host,'bookish_finish_book',[g.club,'iron-flame']);
  await g.rpc(reader,'bookish_rate_book',[g.club,'iron-flame',4,'A signed shelf thought',false]);
  const signedBefore=(await g.rpc(host,'bookish_library',[g.club])).books.find(b=>b.book.id==='iron-flame').favorite_take;
  const before=(await g.rpc(host,'bookish_club_home',[g.club])).members;
  await g.rpc(host,'bookish_rating_action',[rating.favorite_take.id,'block',null]);
  assert.deepEqual((await g.rpc(host,'bookish_club_home',[g.club])).members,before);
  assert.equal((await g.q('select count(*)::int n from bookish_private.actor_blocks'))[0].n,0);
  assert.deepEqual((await g.rpc(host,'bookish_library',[g.club])).books.find(b=>b.book.id==='iron-flame').favorite_take,signedBefore);
  await g.rpc(host,'bookish_set_current_book',[g.club,'yellowface']);await g.rpc(host,'bookish_finish_book',[g.club,'yellowface']);
  await g.rpc(reader,'bookish_rate_book',[g.club,'yellowface',5,'Another anonymous thought',true]);
  assert.ok((await g.rpc(host,'bookish_library',[g.club])).books.filter(b=>b.book.id!=='iron-flame').every(b=>b.favorite_take===null));
  assert.deepEqual((await g.rpc(host,'bookish_club_home',[g.club])).members,before);
 }finally{await g.db.close();}
});
test('attribution switches rotate the public take identifier while moderation continues to apply',async()=>{
 const g=await fixture();try{
  await g.rpc(host,'bookish_finish_book',[g.club,'fourth-wing']);
  const named=await g.rpc(reader,'bookish_rate_book',[g.club,'fourth-wing',4,'A signed thought',false]);
  const anon=await g.rpc(reader,'bookish_rate_book',[g.club,'fourth-wing',4,'An anonymous thought',true]);
  assert.notEqual(named.favorite_take.id,anon.favorite_take.id);
  assert.equal((await g.rpc(host,'bookish_library',[g.club])).books[0].favorite_take.id,anon.favorite_take.id);
  await assert.rejects(g.rpc(host,'bookish_rating_action',[named.favorite_take.id,'report','Old identifier']),/join|club|unavailable/i);
  await g.rpc(host,'bookish_rating_action',[anon.favorite_take.id,'report','Review this thought']);
  const internal=(await g.q('select id from bookish_private.content_reports where kind=$1',['rating']))[0].id;
  await g.service('bookish_review_content',[internal,'hide','Safety reviewer','Reviewed the reported shelf take.']);
  await g.rpc(reader,'bookish_rate_book',[g.club,'fourth-wing',4,'A signed edit',false]);
  assert.equal((await g.rpc(other,'bookish_library',[g.club])).books[0].favorite_take,null);
 }finally{await g.db.close();}
});
test('only the scoped service queue can inspect reported rating text, without author mappings',async()=>{
 const g=await fixture();try{
  await g.rpc(host,'bookish_finish_book',[g.club,'fourth-wing']);
  const rating=await g.rpc(reader,'bookish_rate_book',[g.club,'fourth-wing',4,'A reportable book thought',true]);
  await g.rpc(host,'bookish_rating_action',[rating.favorite_take.id,'report','Review this text']);
  await assert.rejects(g.rpc(host,'bookish_rating_report_queue',[]),/permission/i);
  const reports=await g.service('bookish_rating_report_queue',[]);assert.equal(reports.length,1);assert.equal(reports[0].body,'A reportable book thought');assert.equal(reports[0].book.id,'fourth-wing');
  const serialized=JSON.stringify(reports);for(const key of ['author_id','user_id','signed_name','display_name','anonymous'])assert.ok(!serialized.includes(`"${key}"`));assert.ok(!serialized.includes(reader));
  await g.service('bookish_review_content',[reports[0].report_id,'hide','Safety reviewer','Reviewed the reported shelf take.']);
  assert.equal((await g.rpc(other,'bookish_library',[g.club])).books[0].favorite_take,null);
  assert.deepEqual(await g.service('bookish_rating_report_queue',[]),[]);
 }finally{await g.db.close();}
});
