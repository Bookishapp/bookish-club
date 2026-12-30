import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {fixture,host as iris,reader as cleo,other as mina,outside} from './helpers/tea-db.mjs';

test('signed bookmarks across the upgrade, including both legacy reads',async t=>{
 const f=await fixture({migrations:false});
 t.after(()=>f.db.close());
 const {db,club,q,as,rpc,feed}=f, book='fourth-wing', key=[club,book];
 const names=new Map([[iris,'Iris'],[cleo,'Cleo'],[mina,'Mina']]);
 for(const [id,name] of names)await q('update bookish_profiles set display_name=$1 where id=$2',[name,id]);
 const migrate=async file=>db.exec(await readFile('supabase/migrations/'+file,'utf8'));
 const migration='20261231000100_bookish_bookmarks.sql';
 await db.exec('alter default privileges in schema public grant execute on functions to anon,authenticated,service_role');
 for(const n of (await readdir('supabase/migrations')).sort())if(n.endsWith('.sql')&&n<migration)await migrate(n);
 const log=(u,page)=>rpc(u,'bookish_log_reading',[...key,page]);
 const edition=(u,page,different,finished=false)=>rpc(u,'bookish_log_bookmark_page',[...key,page,finished,false,crypto.randomUUID(),different]);
 const post=(u,page,body,parent=null,different=false)=>rpc(u,'bookish_leave_bookmark',[...key,body,page,names.get(u),different,parent]);
 const legacy=(u,parent=null)=>as(u,'select * from bookish_tea($1,$2,$3)',[...key,parent]);
 const mine=u=>as(u,'select * from bookish_my_bookmarks($1,$2,30)',key);
 const shelf=u=>rpc(u,'bookish_library',[club]);
 const raw=async(u,parent=null)=>({feed:await feed(u,parent),legacy:await legacy(u,parent),mine:await mine(u),
  alerts:await rpc(u,'bookish_notifications'),inbox:await as(u,'select * from bookish_notifications'),
  ...(u===iris?{reports:await as(u,'select * from bookish_host_reports($1)',[club])}:{})});
 const quiet={feed:[],legacy:[],mine:[],alerts:[],inbox:[]};
 await log(iris,210);await log(cleo,209);await log(mina,80);
 const old=await f.post(iris,'Original anonymous thought',210);
 await f.post(iris,'Old child',210,false,old.id);
 assert.equal((await feed(cleo))[0].sealed,true);
 await rpc(iris,'bookish_rate_book',[...key,4,'Old shelf words',true]);
 const [{public_id}]=await q('select public_id from bookish_private.book_ratings');
 await migrate(migration);
 for(const u of names.keys()){
  assert.deepEqual(await feed(u),[]);assert.deepEqual(await legacy(u,old.id),[]);
  assert.doesNotMatch(JSON.stringify(await shelf(u)),/Old shelf words/);
  await assert.rejects(rpc(u,'bookish_rating_action',[public_id,'report','unsafe']),/unavailable/);
  await assert.rejects(as(u,'select * from bookish_takes'),/permission/);
  await assert.rejects(as(u,'select * from bookish_private.book_ratings'),/permission/);
 }
 await assert.rejects(f.post(cleo),/Update Bookish/);
 await assert.rejects(rpc(iris,'bookish_post_take',[...key,'Old version']),/Update Bookish/);
 await assert.rejects(rpc(iris,'bookish_take_action',[old.id,'delete']),/unavailable/);
 await assert.rejects(rpc(iris,'bookish_leave_bookmark',[...key,'Not my name',1,'Mina',false]),/display name/);
 await q("update bookish_profiles set display_name='Anonymous' where id=$1",[iris]);
 await assert.rejects(rpc(iris,'bookish_leave_bookmark',[...key,'No hidden name',1,'Anonymous',false]),/display name/);
 await q("update bookish_profiles set display_name='Iris' where id=$1",[iris]);
 await assert.rejects(post(iris,0,'No page'),/page/);
 await assert.rejects(post(cleo,10,'Old thread',old.id),/unavailable/);
 for(const u of names.keys())await rpc(u,'bookish_share_reading',[club,true]);
 const together=await rpc(cleo,'bookish_reading_together',[club]);
 const before=await raw(cleo);
 const {id}=await post(iris,210,'I owe Darcy an apology.');
 for(const [u,label] of [[iris,'Iris 210'],[cleo,'Cleo 209'],[mina,'Mina 80']]){
  const data=await raw(u);console.log(label,JSON.stringify(data));
  if(u!==iris)assert.deepEqual(data,quiet);
  else{
   assert.equal(data.feed[0].signed_name,'Iris');assert.equal(data.legacy[0].signed_name,'Iris');
   assert.deepEqual(data.mine,[{id,body:data.feed[0].body,page:210,created_at:new Date(data.feed[0].created_at)}]);
   assert.deepEqual(data.alerts,[]);
  }
 }
 assert.deepEqual(await raw(cleo),before);
 assert.deepEqual(await rpc(cleo,'bookish_reading_together',[club]),together);
 await rpc(cleo,'bookish_share_reading',[club,false]);
 for(const target of [id,old.id,crypto.randomUUID()]){
  await assert.rejects(rpc(cleo,'bookish_message_card',['take',target]),/conversation is unavailable/);
  await assert.rejects(rpc(cleo,'bookish_content_action',['take',target,'report','unsafe']),/conversation is unavailable/);
 }
 await assert.rejects(post(cleo,205,'Too early',id),/unavailable/);
 await edition(cleo,210,false);
 const caught=await raw(cleo);console.log('Cleo 210',JSON.stringify(caught));
 assert.equal(caught.feed[0].body,'I owe Darcy an apology.');assert.equal(caught.legacy[0].signed_name,'Iris');
 assert.deepEqual(caught.mine,[]);
 await assert.rejects(rpc(cleo,'bookish_message_card',['take',id]),/unavailable/);
 const low=await post(cleo,205,'An earlier thought',id);
 const beforeLater=await raw(iris);
 const high=await post(cleo,230,'A later thought',id);
 assert.deepEqual(await raw(iris),beforeLater);
 assert.equal((await feed(iris))[0].reply_count,1);
 assert.deepEqual((await legacy(iris,id)).map(x=>x.id),[low.id]);
 await log(cleo,230);await post(cleo,12,'Nested',high.id);
 await log(mina,209);assert.deepEqual(await raw(mina,id),quiet);
 await log(mina,210);
 for(const read of [feed,legacy]){
  assert.deepEqual((await read(mina,id)).map(x=>x.id),[low.id]);
  assert.equal(Number((await read(mina))[0].reply_count),1);
  assert.deepEqual(await read(mina,high.id),[]);
 }
 await log(mina,230);
 console.log('Mina 230 replies',JSON.stringify(await raw(mina,id)));
 assert.equal((await feed(mina,id))[0].signed_name,'Cleo');
 assert.equal((await legacy(mina,high.id))[0].body,'Nested');
 await rpc(mina,'bookish_take_action',[high.id,'report','unsafe']);
 assert.deepEqual((await raw(iris)).reports,[]);
 await assert.rejects(rpc(iris,'bookish_moderate_take',[high.id,'hide']),/unavailable/);
 await log(iris,230);assert.equal((await raw(iris)).reports.length,1);
 await edition(mina,230,true);assert.deepEqual(await raw(mina),quiet);
 await log(mina,240);assert.deepEqual(await raw(mina),quiet);
 await edition(mina,230,true,true);assert.equal((await feed(mina))[0].id,id);
 await log(cleo,80);assert.deepEqual(await raw(cleo),quiet);
 await q('delete from bookish_page_log where user_id=$1',[cleo]);assert.deepEqual(await raw(cleo),quiet);
 assert.deepEqual(await mine(outside),[]);
 await assert.rejects(feed(outside),/club|member/i);
 await log(cleo,210);
 const order=await raw(cleo);
 await post(iris,231,'Further on');
 assert.deepEqual(await raw(cleo),order);
 assert.deepEqual(await rpc(cleo,'bookish_tea_feed',[...key,null,1,0]),order.feed);
 assert.deepEqual(await as(cleo,'select * from bookish_my_bookmarks($1,$2,null)',key),[]);
 await assert.rejects(as(cleo,'select * from bookish_take_reactions'),/permission/);
 const baseline=await shelf(cleo);
 const rating=await rpc(iris,'bookish_rate_privately',[...key,4,'My private note']);
 assert.equal(rating.my_rating.take,'My private note');
 assert.deepEqual(await shelf(cleo),baseline);
 await rpc(iris,'bookish_rate_book',[...key,4,'From the old app',false]);
 assert.deepEqual(await shelf(cleo),baseline);
 await rpc(iris,'bookish_finish_book',key);
 for(const u of names.keys())assert.equal((await shelf(u)).books[0].favorite_take,null);
 assert.deepEqual(await mine(iris),[]);
 assert.deepEqual(await q('select anonymous,take from bookish_private.book_ratings'),[{anonymous:true,take:'Old shelf words'}]);
 assert.deepEqual(await q('select anonymous,signed_name from bookish_takes where anonymous'),Array(2).fill({anonymous:true,signed_name:null}));
 await rpc(iris,'bookish_set_current_book',key);await log(iris,240);
 assert.deepEqual(await feed(iris),[]);
});
