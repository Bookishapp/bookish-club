// A sealed bookmark card, from every seat. The words and the page never travel with it.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture,host as iris,reader as cleo,other as mina,outside} from './helpers/tea-db.mjs';
const book='fourth-wing',words='I owe Darcy an apology.';
async function room(t){
 const f=await fixture();t.after(()=>f.db.close());
 for(const [u,n] of [[iris,'Iris'],[cleo,'Cleo'],[mina,'Mina']])await f.q('update bookish_profiles set display_name=$1 where id=$2',[n,u]);
 const key=[f.club,book],log=(u,page,different=false,finished=false)=>f.rpc(u,'bookish_log_bookmark_page',[...key,page,finished,false,crypto.randomUUID(),different]);
 const leave=(u,n,page,different=false,parent=null,body=words)=>f.rpc(u,'bookish_leave_bookmark',[...key,body,page,n,different,parent]);
 const seen=[],card=async(u,id)=>{const r=await f.rpc(u,'bookish_sealed_bookmark',[id]);seen.push(r);return r;};
 await log(iris,210);
 return {...f,key,log,leave,card,seen};
}
test('behind the page: it says sealed and nothing else, and logging the page opens it',async t=>{
 const f=await room(t),{id}=await f.leave(iris,'Iris',210);
 assert.deepEqual(await f.card(cleo,id),{state:'sealed',opens:'page',club_id:f.club,from:'Iris',mine:false},'no page logged yet');
 await f.log(cleo,209);
 assert.deepEqual(await f.card(cleo,id),{state:'sealed',opens:'page',club_id:f.club,from:'Iris',mine:false});
 assert.deepEqual(await f.marks(cleo),[],'the feed gives no hint either');
 await f.log(cleo,210);
 assert.deepEqual(await f.card(cleo,id),{state:'open',club_id:f.club,from:'Iris',mine:false});
 assert.deepEqual((await f.marks(cleo)).map(x=>[x.id,x.body]),[[id,words]]);
 // Going back a page seals it again, the same as the feed.
 await f.log(cleo,100);assert.equal((await f.card(cleo,id)).state,'sealed');
 assert.deepEqual(await f.card(iris,id),{state:'open',club_id:f.club,from:'Iris',mine:true,finish_only:false});
 assert.doesNotMatch(JSON.stringify(f.seen),/Darcy|210|209|page":|fourth/);
});
test('a bookmark you left ahead of your own page is still yours to send',async t=>{
 const f=await room(t),{id}=await f.leave(cleo,'Cleo',300);
 assert.deepEqual(await f.card(cleo,id),{state:'sealed',opens:'page',club_id:f.club,from:'Cleo',mine:true,finish_only:false});
});
test('two editions wait for the last page, so nobody is told a page that will not open it',async t=>{
 const f=await room(t),{id}=await f.leave(iris,'Iris',210,true);
 await f.log(cleo,300);assert.equal((await f.card(cleo,id)).opens,'finish');
 assert.equal('finish_only' in await f.card(cleo,id),false,'only its writer gets that');assert.equal((await f.card(iris,id)).finish_only,true);
 await f.log(iris,210,false,true);assert.deepEqual([(await f.card(iris,id)).state,(await f.card(iris,id)).finish_only],['open',true],'still known once it is open to them');await f.log(iris,210);
 const same=await f.leave(iris,'Iris',210);assert.equal((await f.card(iris,same.id)).finish_only,false);
 await f.log(mina,300,true);assert.equal((await f.card(mina,same.id)).opens,'finish');
 for(const u of [cleo,mina]){await f.log(u,300,false,true);assert.equal((await f.card(u,id)).state,'open');}
});
test('outside the club, you learn that and nothing more',async t=>{
 const f=await room(t),{id}=await f.leave(iris,'Iris',210);
 assert.deepEqual(await f.card(outside,id),{state:'outside'});
 await f.q('delete from bookish_members where user_id=$1',[mina]);
 assert.deepEqual(await f.card(mina,id),{state:'outside'});
 const invite=await f.rpc(iris,'bookish_create_invite',[f.club,10,7]);await f.rpc(outside,'bookish_redeem_invite',[invite]);
 assert.equal((await f.card(outside,id)).state,'sealed');
 const [{a}]=await f.q("select has_function_privilege('anon','public.bookish_sealed_bookmark(uuid)','execute') a");
 assert.equal(a,false,'signed out, the database says nothing at all');
});
test('deleted, taken down, a reply, an old anonymous take, and a made-up link all look the same',async t=>{
 const f=await room(t);await f.log(cleo,300);await f.log(mina,300);
 const root=await f.leave(iris,'Iris',210),reply=await f.leave(cleo,'Cleo',210,false,root.id,'You do not.');
 const old=await f.post(iris,'An old anonymous take',10),gone={state:'gone'};
 const reported=await f.leave(iris,'Iris',210),down=await f.leave(iris,'Iris',210);
 for(const u of [iris,cleo,mina,outside])for(const id of [reply.id,old.id,crypto.randomUUID()])assert.deepEqual(await f.card(u,id),gone);
 await f.rpc(mina,'bookish_bookmark_action',[reported.id,'report','Look at this']);
 await f.rpc(iris,'bookish_bookmark_action',[root.id,'delete']);
 await f.rpc(iris,'bookish_bookmark_action',[reported.id,'delete']);
 await f.rpc(iris,'bookish_moderate_bookmark',[down.id,'hide']);
 for(const u of [iris,cleo,mina,outside])for(const id of [root.id,reported.id,down.id])assert.deepEqual(await f.card(u,id),gone);
 assert.equal((await f.feed(cleo)).filter(x=>x.id===old.id).length,1,'the old take is still there for the old app');
 const later=await f.leave(iris,'Iris',210);
 await f.q('update bookish_profiles set banned_at=now() where id=$1',[iris]);
 assert.deepEqual(await f.card(cleo,later.id),gone);
});
test('blocked and hidden follow the feed, and a block on an anonymous writer gives nobody away',async t=>{
 const f=await room(t);for(const u of [cleo,mina])await f.log(u,300);
 const one=await f.leave(iris,'Iris',210),two=await f.leave(iris,'Iris',210),old=await f.post(iris,'Anonymous',10);
 await f.rpc(mina,'bookish_take_action',[old.id,'block']);
 assert.equal((await f.card(mina,one.id)).state,'open');
 assert.equal((await f.marks(mina)).length,2);
 await f.rpc(cleo,'bookish_bookmark_action',[two.id,'hide']);
 assert.deepEqual(await f.card(cleo,two.id),{state:'hidden',club_id:f.club});
 await f.rpc(cleo,'bookish_bookmark_action',[one.id,'block']);
 for(const x of [one,two])assert.deepEqual(await f.card(cleo,x.id),{state:'blocked',club_id:f.club});
 // The reader who was blocked is never told.
 const mine=await f.leave(cleo,'Cleo',10);
 assert.equal((await f.card(iris,mine.id)).state,'open');assert.ok((await f.marks(iris)).some(x=>x.id===mine.id));
});
test('once the club finishes the book, the card says so to members',async t=>{
 const f=await room(t),{id}=await f.leave(iris,'Iris',210);
 await f.rpc(iris,'bookish_finish_book',f.key);
 assert.deepEqual(await f.card(cleo,id),{state:'past',club_id:f.club});
 await f.rpc(iris,'bookish_set_current_book',f.key);
 assert.deepEqual(await f.card(cleo,id),{state:'past',club_id:f.club},'reading it again starts fresh');
});
test('open means the feed has it, and every other answer means it does not',async t=>{
 const f=await room(t);
 const marks=[];for(const [u,n,p,d] of [[iris,'Iris',50,false],[iris,'Iris',210,true],[cleo,'Cleo',120,false],[mina,'Mina',400,false]])marks.push((await f.leave(u,n,p,d)).id);
 for(const [page,different,finished] of [[0,false,false],[49,false,false],[50,false,false],[120,true,false],[210,false,false],[400,false,true]])for(const u of [iris,cleo,mina]){
  await f.log(u,page,different,finished);
  const feed=(await f.marks(u)).map(x=>x.id).sort(),open=[];
  for(const id of marks)if((await f.card(u,id)).state==='open')open.push(id);
  assert.deepEqual(open.sort(),feed);
 }
});
test('the file runs twice, and today’s store app keeps sending its own cards',async t=>{
 const f=await room(t),old=await f.post(iris,'Anonymous',10),signed=await f.leave(iris,'Iris',10);
 const before=await f.rpc(iris,'bookish_message_card',['take',old.id]);
 const file=await readFile('supabase/migrations/20261231000300_bookish_sealed_cards.sql','utf8');
 await f.db.exec(file);await f.db.exec(file);
 assert.deepEqual(await f.rpc(iris,'bookish_message_card',['take',old.id]),before);
 assert.deepEqual([before.kind,before.label,before.page],['take','Anonymous',10]);
 await assert.rejects(f.rpc(iris,'bookish_message_card',['take',signed.id]),/unavailable/);
 await assert.rejects(f.rpc(iris,'bookish_message_card',['bookmark',signed.id]),/card kind/);
});
