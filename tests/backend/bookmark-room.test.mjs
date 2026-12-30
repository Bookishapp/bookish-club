// What an updated phone can do in a bookmark room. The old Tea is covered by tea-hosting.test.mjs.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,host,reader,other,outside} from './helpers/tea-db.mjs';
let f;before(async()=>{f=await fixture();});after(()=>f?.db.close());
const noAuthor=value=>{const s=JSON.stringify(value);for(const key of ['author_id','signed_name','display_name','email','mine'])assert.ok(!s.includes(`"${key}"`),key);for(const id of [host,reader,other])assert.ok(!s.includes(id),'Author identifier');};
test('Bookmarks require a positive page, a profile signature, and at most 280 characters',async()=>{
 await assert.rejects(f.bookmark(reader,'x',null,false),/page|finish/i);
 for(const [page,dnf] of [[-1,false],[100001,false],[0,true]])await assert.rejects(f.bookmark(reader,'x',page,dnf),/page|finish/i);
 for(const body of ['', ' '.repeat(3),'x'.repeat(281)])await assert.rejects(f.bookmark(reader,body),/280|text|take/i);
 await assert.rejects(f.rpc(reader,'bookish_post_take',[f.club,'fourth-wing','Signed',true,1]),/anonymous/i);
 noAuthor(await f.bookmark(reader,'x'.repeat(280),1));noAuthor(await f.bookmark(other,'Other edition',1,true));
});
test('filter rejects slurs, email, phone, street addresses, and invisible-character evasions',async()=>{
 for(const body of ['you faggot','contact me at tea@example.com','Call +1 (415) 555-0123','123 Main Street','42B North Oak Avenue','t\u200bea@example.com','４１５５５５０１２３'])await assert.rejects(f.bookmark(reader,body),/book|personal|filter/i,body);
});
test('filter allows ordinary page, chapter, year-range, and ISBN discussion',async()=>{
 for(const body of ['I read 50 pages of the court scenes and cried','At 120 pages in the way she lies is wild','Chapter 3 of the place','I was 3 chapters into the drive home','The 1999-2005 timeline confused me','ISBN 9780593099322 edition','ISBN 9791234567896 edition'])await f.bookmark(other,body,1);
 await f.q('delete from bookish_private.tea_post_events');
});
test('spoilers use the caller page even with shield disabled and only the new feed shows the signature only after unlocking',async()=>{
 const {id}=await f.bookmark(reader,'The secret at the wall',100);
 await f.rpc(other,'bookish_member_preferences',[f.club,false,false,false]);
 let t=(await f.marks(other)).find(t=>t.id===id);assert.equal(t,undefined);
 await assert.rejects(f.rpc(other,'bookish_sip_bookmark',[id,true]),/conversation|sealed/i);
 await f.rpc(other,'bookish_log_page',[f.club,'fourth-wing',100]);
 t=(await f.marks(other)).find(t=>t.id===id);assert.equal(t.body,'The secret at the wall');assert.equal(t.signed_name,'Reader');
 const legacy=await f.as(other,'select * from bookish_tea($1,$2)',[f.club,'fourth-wing']);assert.deepEqual(legacy,[]);assert.deepEqual(await f.feed(other),[]);
 for(const u of [reader,host])await f.rpc(u,'bookish_log_page',[f.club,'fourth-wing',100]);
 const reply=await f.bookmark(other,'A reply at this page',1,false,id);await f.rpc(host,'bookish_moderate_bookmark',[id,'hide']);assert.equal((await f.marks(other,id)).length,0);noAuthor(reply);
});
test('one sip per member has aggregate counts and supports idempotent removal',async()=>{
 const {id}=await f.bookmark(reader,'A sip-worthy thought',1);
 await f.rpc(other,'bookish_sip_bookmark',[id,true]);await f.rpc(other,'bookish_sip_bookmark',[id,true]);let t=(await f.marks(other)).find(t=>t.id===id);assert.equal(t.sips,1);assert.equal(t.sipped,true);
 await f.rpc(host,'bookish_sip_bookmark',[id,true]);assert.equal((await f.marks(reader)).find(t=>t.id===id).sips,2);
 await f.rpc(other,'bookish_sip_bookmark',[id,false]);assert.equal((await f.marks(other)).find(t=>t.id===id).sips,1);
});
test('content actions hide, report, and block readers without disclosing their account IDs',async()=>{
 const a=await f.bookmark(host,'Report this thought',1);await f.rpc(reader,'bookish_bookmark_action',[a.id,'report','Unsafe']);assert.ok(!(await f.marks(reader)).some(t=>t.id===a.id));noAuthor(await f.rpc(host,'bookish_bookmark_reports',[f.club]));
 await f.rpc(other,'bookish_bookmark_action',[a.id,'block',null]);const b=await f.bookmark(host,'Later thought',1);assert.ok(!(await f.marks(other)).some(t=>t.id===b.id));
 await assert.rejects(f.rpc(reader,'bookish_moderate_bookmark',[b.id,'hide']),/host/i);
 await f.rpc(host,'bookish_moderate_bookmark',[b.id,'hide']);assert.ok(!(await f.marks(reader)).some(t=>t.id===b.id));
});
test('raw tables, private helpers, escalation, outsiders, and anonymous sessions cannot leak Tea authors',async()=>{
 for(const table of ['bookish_takes','bookish_take_reactions','bookish_private.take_authors'])await assert.rejects(f.as(host,`select * from ${table}`),/permission/i);
 await assert.rejects(f.service('bookish_escalate_author',[crypto.randomUUID(),'reviewer','A legitimate safety reason']),/does not exist|permission/i);
 await assert.rejects(f.as(reader,'select bookish_private.content_verdict($1,$2)',[f.club,'hello']),/permission/i);
 await assert.rejects(f.marks(outside),/member|join|club/i);await assert.rejects(f.bookmark(outside),/member|join|club/i);
 const {id}=await f.bookmark(host,'Safe card example',1);await assert.rejects(f.rpc(reader,'bookish_message_card',['take',id]),/unavailable/);
 await f.db.exec('set role anon');try{await assert.rejects(f.q('select bookish_bookmarks($1,$2)',[f.club,'fourth-wing']),/permission/i);}finally{await f.db.exec('reset role');}
});
test('rate limit survives deleting takes and cannot be bypassed by legacy RPCs',async()=>{
 await f.q('delete from bookish_private.tea_post_events');
 for(let i=0;i<10;i++){const {id}=await f.bookmark(reader,`Rate example ${i}`,1);await f.rpc(reader,'bookish_bookmark_action',[id,'delete']);}
 await assert.rejects(f.bookmark(reader,'Too many',1),/settle|moment|limit/i);
 await assert.rejects(f.rpc(reader,'bookish_post_take',[f.club,'fourth-wing','Legacy bypass',false,0]),/settle|moment/i);
 await f.q('delete from bookish_private.tea_post_events');
});
test('bookmarks stay silent while votes and join requests retain notifications',async()=>{
 await f.q('delete from bookish_private.actor_blocks');await f.q('delete from bookish_private.tea_post_events');await f.rpc(other,'bookish_log_page',[f.club,'fourth-wing',50]);
 const low=await f.bookmark(reader,'NEVER INCLUDE BODY IN NOTIFICATION',40);const high=await f.bookmark(reader,'SEALED BODY',90);
 const vote=await f.rpc(host,'bookish_open_vote',[f.club,new Date(Date.now()+86400000).toISOString(),['fourth-wing','yellowface'],false]);
 await f.q("insert into bookish_city_centers values('Austin','TX',30,-97) on conflict do nothing");await f.rpc(host,'bookish_set_visibility',[f.club,'private']);const request=await f.rpc(outside,'bookish_join_club',[f.club,'Hello']);
 const notifications=await f.rpc(other,'bookish_club_notices');assert.ok(!notifications.some(n=>n.kind==='new_take'||n.target_id===low.id));assert.ok(!notifications.some(n=>n.target_id===high.id));assert.ok(notifications.some(n=>n.kind==='vote_opened'&&n.target_id===vote));assert.ok(!JSON.stringify(notifications).includes('BODY'));
 assert.ok((await f.rpc(host,'bookish_club_notices')).some(n=>n.kind==='join_request'&&n.target_id===request.request_id));assert.ok(!(await f.rpc(reader,'bookish_club_notices')).some(n=>n.kind==='join_request'));
 await f.rpc(other,'bookish_mark_notifications_read',[null]);assert.ok((await f.rpc(other,'bookish_club_notices')).every(n=>n.read_at));
 assert.equal((await f.as(outside,'select * from bookish_notifications')).length,0);
 await f.rpc(other,'bookish_bookmark_action',[low.id,'hide',null]);assert.ok(!(await f.rpc(other,'bookish_club_notices')).some(n=>n.target_id===low.id));
});
test('Different-edition bookmarks and replies remain sealed until finished, and a new reading cycle resets spoiler access',async()=>{
 await f.q('delete from bookish_private.tea_post_events');
 const dnf=await f.bookmark(reader,'A whole-book DNF thought',1,true);assert.equal((await f.marks(other)).find(t=>t.id===dnf.id),undefined);
 await f.rpc(other,'bookish_log_reading',[f.club,'fourth-wing',100,true,false]);assert.equal((await f.marks(other)).find(t=>t.id===dnf.id).body,'A whole-book DNF thought');
 const reply=await f.bookmark(other,'Reply inherits whole-book seal',1,false,dnf.id);assert.equal((await f.marks(host,dnf.id)).find(t=>t.id===reply.id),undefined);
 await f.rpc(host,'bookish_finish_book',[f.club,'fourth-wing']);await f.rpc(host,'bookish_set_current_book',[f.club,'fourth-wing']);assert.equal((await f.marks(other)).find(t=>t.id===dnf.id),undefined);
});

test('the private line belongs to its writer, and a report never leaves the club without its host',async()=>{
 const g=await fixture();try{
  const book=[g.club,'fourth-wing'];
  const mine=await g.rpc(reader,'bookish_rate_privately',[...book,4,'Only for me']);
  assert.deepEqual(mine.my_rating,{hearts:4,take:'Only for me',private:true});
  await g.rpc(host,'bookish_finish_book',book);
  for(const u of [host,other])assert.doesNotMatch(JSON.stringify([await g.rpc(u,'bookish_shelf',[g.club]),await g.rpc(u,'bookish_library',[g.club])]),/Only for me/);
  for(const hearts of [0,6,null])await assert.rejects(g.rpc(reader,'bookish_rate_privately',[...book,hearts,'']),/stars/);
  await assert.rejects(g.rpc(reader,'bookish_rate_privately',[...book,4,'x'.repeat(281)]),/280/);
  await assert.rejects(g.rpc(outside,'bookish_shelf',[g.club]),/member|join|club/i);
  await assert.rejects(g.rpc(outside,'bookish_rate_privately',[...book,4,'']),/member|join|club/i);
 }finally{await g.db.close();}
});
test('a new phone and an old phone never read each other’s words',async()=>{
 const g=await fixture();try{
  for(const u of [host,reader,other])await g.rpc(u,'bookish_log_reading',[g.club,'fourth-wing',300,false,false]);
  const old=await g.post(reader,'Nobody knows who wrote this',10);
  const signed=await g.bookmark(reader,'Everybody knows who wrote this',10);
  for(const u of [host,reader,other]){
   assert.deepEqual((await g.feed(u)).map(x=>x.id),[old.id]);
   assert.deepEqual((await g.marks(u)).map(x=>x.id),[signed.id]);
  }
  // Even with the exact ID, neither set of calls opens the other kind.
  await assert.rejects(g.rpc(other,'bookish_sip',[signed.id,true]),/unavailable/);
  await assert.rejects(g.rpc(other,'bookish_message_card',['take',signed.id]),/unavailable/);
  await assert.rejects(g.post(other,'Reply',10,false,signed.id),/unavailable/);
  await assert.rejects(g.rpc(other,'bookish_sip_bookmark',[old.id,true]),/unavailable/);
  await assert.rejects(g.bookmark(other,'Reply',10,false,old.id),/unavailable/);
  await assert.rejects(g.rpc(other,'bookish_bookmark_action',[old.id,'report','Unsafe']),/unavailable/);
  await assert.rejects(g.rpc(host,'bookish_moderate_bookmark',[old.id,'hide']),/unavailable/);
  assert.equal((await g.rpc(other,'bookish_notifications')).filter(n=>n.kind==='new_take').length,1);
  assert.deepEqual(await g.rpc(other,'bookish_club_notices'),[]);
  // Reports stay on their own desk too.
  await g.rpc(other,'bookish_content_action',['take',old.id,'report','Old report']);
  await g.rpc(other,'bookish_bookmark_action',[signed.id,'report','New report']);
  assert.deepEqual((await g.as(host,'select reason from bookish_host_reports($1)',[g.club])).map(r=>r.reason),['Old report']);
  assert.deepEqual((await g.as(host,'select reason from bookish_bookmark_reports($1)',[g.club])).map(r=>r.reason),['New report']);
 }finally{await g.db.close();}
});
test('blocking an anonymous writer never gives away their name by hiding their bookmarks',async()=>{
 const g=await fixture();try{
  await g.rpc(other,'bookish_log_reading',[g.club,'fourth-wing',300,false,false]);
  const old=await g.post(reader,'An anonymous thought',10);
  const signed=await g.bookmark(reader,'A signed thought',10);
  await g.rpc(other,'bookish_content_action',['take',old.id,'block',null]);
  assert.deepEqual((await g.marks(other)).map(x=>x.id),[signed.id]);
  await g.rpc(other,'bookish_bookmark_action',[signed.id,'block',null]);
  assert.deepEqual(await g.marks(other),[]);
  await g.bookmark(reader,'Another signed thought',10);assert.deepEqual(await g.marks(other),[]);
  // A block from the member list covers bookmarks as well.
  await g.rpc(host,'bookish_log_reading',[g.club,'fourth-wing',300,false,false]);
  assert.equal((await g.marks(host)).length,2);
  await g.rpc(host,'bookish_content_action',['member',reader,'block',null]);assert.deepEqual(await g.marks(host),[]);
 }finally{await g.db.close();}
});
test('your own bookmark says so to you alone, and deleting it takes its replies and nothing else',async()=>{
 const g=await fixture();try{
  for(const u of [host,reader,other])await g.rpc(u,'bookish_log_reading',[g.club,'fourth-wing',300,false,false]);
  const old=await g.post(reader,'An old anonymous take',10);
  const mine=await g.bookmark(reader,'Mine to delete',10),kept=await g.bookmark(other,'Somebody else’s',10);
  const reply=await g.bookmark(other,'A friend’s reply',10,false,mine.id);await g.bookmark(host,'A reply to the reply',10,false,reply.id);
  const flags=async(u,p)=>Object.fromEntries((await g.marks(u,p)).map(x=>[x.id,x.mine]));
  assert.deepEqual(await flags(reader),{[mine.id]:true,[kept.id]:false});
  assert.deepEqual(await flags(other),{[mine.id]:false,[kept.id]:true});
  assert.deepEqual(await flags(host),{[mine.id]:false,[kept.id]:false});
  assert.deepEqual(await flags(other,mine.id),{[reply.id]:true});
  assert.ok((await g.feed(reader)).every(x=>!('mine' in x)),'the old feed never says whose take it is');
  for(const u of [host,other])await assert.rejects(g.rpc(u,'bookish_bookmark_action',[mine.id,'delete']),/report, hide, block or delete/);
  await assert.rejects(g.rpc(reader,'bookish_bookmark_action',[old.id,'delete']),/unavailable/);
  // Deleting only a reply leaves the bookmark.
  const extra=await g.bookmark(reader,'My own reply',10,false,mine.id);await g.rpc(reader,'bookish_bookmark_action',[extra.id,'delete']);
  assert.deepEqual(Object.keys(await flags(host,mine.id)),[reply.id]);
  await g.rpc(reader,'bookish_bookmark_action',[mine.id,'delete']);
  for(const u of [host,reader,other]){assert.deepEqual(Object.keys(await flags(u)),[kept.id]);assert.deepEqual(await g.marks(u,mine.id),[]);}
  assert.deepEqual((await g.q('select body from bookish_takes order by body')).map(x=>x.body),['An old anonymous take','Somebody else’s']);
  await assert.rejects(g.rpc(reader,'bookish_bookmark_action',[mine.id,'delete']),/unavailable/);
 }finally{await g.db.close();}
});
test('deleting a reported bookmark takes it off every phone without erasing the report',async()=>{
 const g=await fixture();try{
  for(const u of [host,reader,other])await g.rpc(u,'bookish_log_reading',[g.club,'fourth-wing',300,false,false]);
  const root=await g.bookmark(reader,'The bookmark',10),reply=await g.bookmark(other,'An unkind reply',10,false,root.id);
  await g.rpc(host,'bookish_bookmark_action',[reply.id,'report','Unkind']);
  await g.rpc(reader,'bookish_bookmark_action',[root.id,'delete']);
  for(const u of [host,reader,other]){assert.deepEqual(await g.marks(u),[]);assert.deepEqual(await g.marks(u,root.id),[]);}
  assert.deepEqual(await g.q('select reason,review_status from bookish_private.reports'),[{reason:'Unkind',review_status:'pending'}]);
 }finally{await g.db.close();}
});
