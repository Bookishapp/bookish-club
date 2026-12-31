// Two phones through every step of going live, and back out of each one.
// old() is every call the shipped app makes in the Tea. fresh() is every call the updated app makes.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {fixture,host,reader,other,outside} from './helpers/tea-db.mjs';
const open=['20261231000100_bookish_bookmarks.sql','20261231000200_bookish_club_night.sql','20261231000300_bookish_sealed_cards.sql'];
const sql=file=>readFile('supabase/'+file,'utf8');
const book='fourth-wing',phone='99000000-0000-4000-8000-000000000001';
async function club(){
 const f=await fixture({beforeBookmarks:true});
 const {q,rpc,as,db}=f,key=[f.club,book];
 for(const [u,n] of [[host,'Mina'],[reader,'Iris'],[other,'Cleo']]){
  await q('update bookish_profiles set display_name=$1 where id=$2',[n,u]);
  await rpc(u,'bookish_log_reading',[...key,300,false,false]);
 }
 const run=async(...files)=>{for(const n of files)await db.exec(await sql(n));};
 const steps={half:()=>run('migrations/'+open[0]),open:()=>run(...open.map(n=>'migrations/'+n)),undoOpen:()=>run('later/undo-open.sql'),
  close:()=>run('later/close-old-tea.sql'),undoClose:()=>run('later/undo-close-old-tea.sql')};
 const old=async u=>({feed:await f.feed(u),tea:await as(u,'select * from bookish_tea($1,$2)',key),place:await rpc(u,'bookish_reading_together',[f.club]),
  shelf:await rpc(u,'bookish_library',[f.club]),notices:await rpc(u,'bookish_notifications'),home:await rpc(u,'bookish_club_home',[f.club]),
  filters:await rpc(u,'bookish_my_content_filters'),...(u===host?{desk:await as(u,'select * from bookish_host_reports($1)',[f.club])}:{})});
 const fresh=async u=>({feed:await f.marks(u),mine:await as(u,'select * from bookish_my_bookmarks($1,$2,30)',key),place:await rpc(u,'bookish_bookmark_place',[f.club]),
  shelf:await rpc(u,'bookish_shelf',[f.club]),notices:await rpc(u,'bookish_club_notices'),home:await rpc(u,'bookish_club_home',[f.club]),
  ...(u===host?{desk:await as(u,'select * from bookish_bookmark_reports($1)',[f.club])}:{})});
 const sign=(u,name,body,page=10,parent=null)=>rpc(u,'bookish_leave_bookmark',[...key,body,page,name,false,parent]);
 const night=async(u,m,action,body=null,ref=null)=>rpc(u,'bookish_club_night',[f.club,m,action,phone,ref,body,true,await f.bowl(m)]);
 const schedule=(days=2)=>rpc(host,'bookish_schedule_meeting',[f.club,new Date(Date.now()+days*86400000).toISOString(),'Friday','Home',null]);
 // Every word anybody ever wrote, wherever it's stored.
 const words=async()=>{
  const has=async t=>(await q('select to_regclass($1) r',[t]))[0].r;
  const rows=[...await q('select id::text k,body,anonymous::text a,signed_name s from bookish_takes order by 1'),
   ...await q('select take_id::text k,author_id::text body from bookish_private.take_authors order by 1'),
   ...await q('select user_id::text k,take body,anonymous::text a from bookish_private.book_ratings order by 1')];
  for(const t of ['notes','returns'])if(await has('bookish_night.'+t))rows.push(...await q(`select writer::text k,body from bookish_night.${t} order by 1,2`));
  return JSON.stringify(rows);
 };
 return {...f,key,steps,old,fresh,sign,night,schedule,words};
}
// Clocks move between two reads. Nothing else may.
const same=(a,b,why)=>assert.deepEqual(JSON.parse(JSON.stringify(a??null)),JSON.parse(JSON.stringify(b??null)),why);
const everybody=[host,reader,other];

test('nothing applies the close step or an undo by accident',async()=>{
 assert.deepEqual((await readdir('supabase/migrations')).filter(n=>/close|undo|later/i.test(n)),[]);
 for(const n of await readdir('supabase/later'))if(n.endsWith('.sql')){
  const text=await sql('later/'+n);
  assert.doesNotMatch(text,/delete\s+from\s+public\.bookish_takes|truncate|update\s+public\.bookish_takes|drop\s+schema/i,n);
 }
});

test('open: the old app is unchanged, and neither app sees the other’s words',async t=>{
 const f=await club();t.after(()=>f.db.close());
 const {rpc,post,feed,marks}=f;
 const take=await post(reader,'Anonymous before the update',10);
 const child=await post(other,'Anonymous reply',10,false,take.id);
 await post(host,'Sealed until 400',400);
 await rpc(reader,'bookish_rate_book',[...f.key,4,'An old shelf quote',true]);
 await rpc(host,'bookish_content_action',['take',child.id,'report','Please look']);
 const before={};for(const u of everybody)before[u]=await f.old(u);
 await f.steps.open();
 for(const u of everybody)same(await f.old(u),before[u],'the open step alone changes nothing an old phone reads');
 // The updated phones start talking.
 const signed=await f.sign(reader,'Iris','I owe Darcy an apology.');
 await f.sign(other,'Cleo','You do not.',10,signed.id);
 await rpc(other,'bookish_sip_bookmark',[signed.id,true]);
 await rpc(other,'bookish_bookmark_action',[signed.id,'report','Look at this']);
 const m=await f.schedule();
 await f.night(reader,m,'save','A take for the bowl');
 for(const u of everybody){
  const now=await f.old(u);
  assert.doesNotMatch(JSON.stringify(now),/Darcy|You do not|for the bowl|Look at this/);
  for(const k of ['feed','tea','shelf','filters','desk'])same(now[k],before[u][k],k);
  assert.doesNotMatch(JSON.stringify(await f.fresh(u)),/Anonymous before|Anonymous reply|Sealed until 400|old shelf quote|Please look|new_take|for the bowl/);
 }
 assert.deepEqual((await marks(host)).map(x=>[x.signed_name,x.body,x.reply_count]),[['Iris','I owe Darcy an apology.',1]]);
 // An old phone still posts, replies, sips, rates, reports, moderates, and shares, just like yesterday.
 const later=await post(other,'Anonymous after the update',10);
 await post(host,'Another anonymous reply',10,false,later.id);
 await rpc(reader,'bookish_sip',[later.id,true]);
 const row=(await feed(host)).find(x=>x.id===later.id);
 assert.deepEqual([row.sips,row.reply_count,row.sealed],[1,1,false]);
 assert.equal((await rpc(host,'bookish_message_card',['take',later.id])).label,'Anonymous');
 assert.ok((await rpc(reader,'bookish_notifications')).some(n=>n.kind==='new_take'&&n.target_id===later.id));
 await rpc(other,'bookish_rate_book',[...f.key,5,'Another old quote',false]);
 await rpc(host,'bookish_moderate_take',[child.id,'hide']);
 assert.equal((await feed(reader,take.id)).length,0);
 // Saving a private line on a new phone doesn't disturb the quote or its place on the old shelf.
 const quote=await f.q('select take,anonymous,public_id,updated_at from bookish_private.book_ratings where user_id=$1',[reader]);
 await rpc(reader,'bookish_rate_privately',[...f.key,3,'Private to Iris']);
 same(await f.q('select take,anonymous,public_id,updated_at from bookish_private.book_ratings where user_id=$1',[reader]),quote);
 await rpc(host,'bookish_finish_book',f.key);
 const shelf=await rpc(host,'bookish_library',[f.club]);
 assert.equal(shelf.books[0].favorite_take.body,'Another old quote');
 assert.equal((await rpc(host,'bookish_shelf',[f.club])).books[0].favorite_take,null);
 assert.doesNotMatch(JSON.stringify([shelf,await f.old(host),await f.fresh(host)]),/Private to Iris/);
});

test('undo open keeps every word, the old app never notices, and opening again brings it all back',async t=>{
 const f=await club();t.after(()=>f.db.close());
 const {rpc}=f;
 await f.post(reader,'Anonymous',10);await f.steps.open();
 const signed=await f.sign(reader,'Iris','Signed and kept');
 await f.sign(other,'Cleo','A kept reply',10,signed.id);
 await rpc(reader,'bookish_rate_privately',[...f.key,4,'A kept line']);
 const m=await f.schedule(),moved=await f.schedule(3);
 await f.night(reader,m,'save','A kept take');await f.night(other,moved,'save','A moved take');
 const words=await f.words(),fresh=await f.fresh(host),old=await f.old(host);
 await f.steps.undoOpen();
 assert.equal(await f.words(),words);
 same(await f.old(host),old);
 const again=await f.post(other,'The old app still posts',10);
 assert.ok((await f.feed(host)).some(x=>x.id===again.id));
 for(const call of [()=>f.marks(host),()=>f.sign(reader,'Iris','No'),()=>f.night(reader,m,'status'),()=>rpc(host,'bookish_shelf',[f.club])])await assert.rejects(call(),/permission/);
 // The old app moves one meeting and somebody signs in while club night is off.
 await rpc(host,'bookish_edit_meeting',[moved,new Date(Date.now()+5*86400000).toISOString(),'Friday','Home',null,false]);
 await f.q("insert into bookish_private.auth_attempts(email_hash,ip_hash,action) values('a','b','start')");
 assert.match(await f.words(),/A kept take/);assert.match(await f.words(),/A moved take/);
 await f.steps.open();
 same((await f.fresh(host)).feed,fresh.feed);
 assert.equal((await f.night(reader,m,'mine')).body,'A kept take');
 assert.equal((await rpc(reader,'bookish_shelf',[f.club])).books[0].my_rating.take,'A kept line');
 assert.deepEqual((await rpc(other,'bookish_club_night',[f.club,null,'returns'])).lines,['A moved take']);
});

test('undo open works when only the first file went in, and both files go in cleanly afterward',async t=>{
 const f=await club();t.after(()=>f.db.close());
 const {rpc,q}=f;
 const take=await f.post(reader,'Anonymous',10),before={};
 for(const u of everybody)before[u]=await f.old(u);
 await f.steps.undoOpen();
 for(const u of everybody)same(await f.old(u),before[u],'undoing a step that never ran changes nothing');
 await f.steps.half();
 assert.equal((await q("select to_regprocedure('public.bookish_club_night(uuid,uuid,text,uuid,uuid,text,boolean,uuid)') r"))[0].r,null);
 const signed=await f.sign(reader,'Iris','Signed between the two files');
 const words=await f.words();
 await f.steps.undoOpen();
 assert.equal(await f.words(),words);
 // Every new call is off for a signed-in phone and for a stranger.
 const names=[...(await sql('checks/club-night-go-live.sql')).matchAll(/'open','(public\.[^']+)'/g)].map(x=>x[1]);
 assert.equal(names.length,14);
 const access=()=>q("select f,to_regprocedure(f) is not null there,coalesce(has_function_privilege('authenticated',to_regprocedure(f),'execute'),false) member,coalesce(has_function_privilege('anon',to_regprocedure(f),'execute'),false) stranger from unnest($1::text[]) f",[names]);
 const off=await access();
 assert.equal(off.filter(x=>x.there).length,12);assert.deepEqual(off.filter(x=>x.member||x.stranger),[]);
 for(const call of [()=>f.marks(host),()=>f.sign(reader,'Iris','No'),()=>rpc(reader,'bookish_bookmark_action',[signed.id,'delete']),()=>rpc(host,'bookish_shelf',[f.club])])await assert.rejects(call(),/permission/);
 // Today's app carries on: read, post, reply, sip, and rate.
 for(const u of everybody)same((await f.old(u)).feed,before[u].feed);
 const again=await f.post(other,'The old app still posts',10);await f.post(host,'And replies',10,false,take.id);
 await rpc(host,'bookish_sip',[again.id,true]);await rpc(other,'bookish_rate_book',[...f.key,4,'And rates',true]);
 assert.deepEqual((await f.feed(reader)).map(x=>[x.id,x.sips,x.reply_count]).sort(),[[again.id,1,0],[take.id,0,1]].sort());
 await f.steps.open();
 assert.deepEqual((await access()).filter(x=>!x.member||x.stranger),[]);
 assert.deepEqual((await f.marks(host)).map(x=>x.id),[signed.id]);
 const m=await f.schedule();assert.deepEqual(await f.night(reader,m,'save','And the bowl opens'),{state:'saved'});
 await f.steps.undoOpen();assert.deepEqual((await access()).filter(x=>x.member||x.stranger),[]);
});

test('close: old takes leave everywhere, old posting is told to update, and new phones carry on',async t=>{
 const f=await club();t.after(()=>f.db.close());
 const {rpc,q}=f;
 const early=f.steps.close();await assert.rejects(early,/open step first/);await f.db.exec('rollback');
 const take=await f.post(reader,'Archive me',10);
 const reply=await f.post(other,'Archive my reply',10,false,take.id);
 await rpc(reader,'bookish_rate_book',[...f.key,4,'Archive my quote',true]);
 await rpc(host,'bookish_content_action',['take',reply.id,'report','Archive my report']);
 const [{public_id}]=await q('select public_id from bookish_private.book_ratings');
 await f.steps.open();
 const signed=await f.sign(reader,'Iris','I owe Darcy an apology.');
 const m=await f.schedule();await f.night(reader,m,'save','A take for the bowl');
 await rpc(host,'bookish_finish_book',f.key);await rpc(host,'bookish_set_current_book',f.key);
 for(const u of everybody)await rpc(u,'bookish_log_reading',[...f.key,300,false,false]);
 const now=await f.sign(other,'Cleo','Still here.');
 const words=await f.words(),fresh={},old={};
 for(const u of everybody){fresh[u]=await f.fresh(u);old[u]=await f.old(u);}
 assert.match(JSON.stringify(old),/Archive me/);
 await f.steps.close();
 assert.equal(await f.words(),words,'not one stored word, name, or author changed');
 for(const u of everybody){
  same(await f.fresh(u),fresh[u],'a new phone sees no difference');
  const seen=await f.old(u);
  assert.doesNotMatch(JSON.stringify(seen),/Archive|Darcy|Still here|for the bowl/);
  assert.equal(seen.feed.length,1);assert.match(seen.feed[0].body,/^A note from Bookish: Update Bookish/);
  assert.ok(seen.feed[0].body.length<=280);
  assert.equal(seen.tea.length,1);
  assert.deepEqual([await f.feed(u,take.id),await f.feed(u,seen.feed[0].id)],[[],[]]);
  // The old widget counts unread new takes and sealed takes.
  assert.equal(seen.notices.filter(n=>n.kind==='new_take').length+seen.feed.filter(x=>x.sealed).length,0);
  assert.ok(seen.shelf.books.every(b=>b.favorite_take===null));
 }
 // Search finds books, clubs, and nothing anybody wrote.
 assert.doesNotMatch(JSON.stringify(await rpc(outside,'bookish_visibility_directory').catch(()=>[])),/Archive/);
 await assert.rejects(f.post(other,'Posting from an old phone',10),/Update Bookish/);
 await assert.rejects(rpc(other,'bookish_post_take',[...f.key,'Older still']),/Update Bookish/);
 for(const id of [take.id,reply.id,signed.id]){
  await assert.rejects(rpc(host,'bookish_message_card',['take',id]),/unavailable/);
  await assert.rejects(rpc(other,'bookish_sip',[id,true]),/unavailable/);
  await assert.rejects(rpc(reader,'bookish_take_action',[id,'delete']),/unavailable/);
  await assert.rejects(rpc(host,'bookish_moderate_take',[id,'hide']),/unavailable/);
  await assert.rejects(rpc(host,'bookish_content_action',['take',id,'hide',null]),/unavailable/);
 }
 await assert.rejects(rpc(host,'bookish_rating_action',[public_id,'report','x']),/unavailable/);
 // The rest of an old phone still works: pages, stars, dates, RSVPs, and votes.
 await rpc(other,'bookish_log_reading',[...f.key,310,false,false]);
 const rated=await rpc(other,'bookish_rate_book',[...f.key,5,'From an old phone',false]);
 assert.deepEqual(rated.my_rating,{hearts:5,take:'From an old phone',anonymous:true});
 assert.doesNotMatch(JSON.stringify([await f.old(host),await f.fresh(host)]),/From an old phone/);
 const next=await f.schedule();await rpc(other,'bookish_rsvp',[next,'yes']);
 assert.equal((await rpc(host,'bookish_meeting_detail',[next])).counts.yes,1);
 // New phones keep posting.
 await rpc(reader,'bookish_sip_bookmark',[now.id,true]);await f.sign(reader,'Iris','And so am I.',10,now.id);
 assert.equal((await f.marks(host))[0].reply_count,1);
 assert.equal((await f.service('bookish_claim_reminders')).length,0);
});

test('undo close puts every old take back exactly, running anything twice is safe, and nothing new is lost',async t=>{
 const f=await club();t.after(()=>f.db.close());
 const {rpc,q}=f;
 const take=await f.post(reader,'Anonymous',10);await f.post(other,'Reply',10,false,take.id);
 await rpc(reader,'bookish_rate_book',[...f.key,4,'A quote',true]);
 await f.steps.open();await f.sign(reader,'Iris','Signed');
 const defs=()=>q("select p.oid::regprocedure::text f,pg_get_functiondef(p.oid) d,p.proacl::text a from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','bookish_private','bookish_night') and p.prokind='f' order by 1");
 const code=await defs(),old={};for(const u of everybody)old[u]=await f.old(u);
 await f.steps.undoClose();same(await defs(),code,'undoing a step that never ran does nothing');
 await f.steps.close();await f.steps.close();
 await assert.rejects(f.steps.undoOpen(),/undo-close-old-tea/);await f.db.exec('rollback');
 const during=await f.sign(other,'Cleo','Posted while closed');
 await rpc(other,'bookish_rate_book',[...f.key,5,'Saved while closed',false]);
 await f.steps.undoClose();
 same(await defs(),code,'every function and permission is back exactly');
 for(const u of [host,reader])for(const k of ['feed','tea','notices','filters','desk'])same((await f.old(u))[k],old[u][k],k);
 assert.ok((await f.marks(host)).some(x=>x.id===during.id));
 assert.equal((await rpc(other,'bookish_shelf',[f.club])).books[0].my_rating.take,'Saved while closed');
 await f.post(other,'Old posting works again',10);
 await f.steps.undoClose();await f.steps.close();await f.steps.undoClose();same(await defs(),code);
});

test('one old phone in a club where everybody else updated',async t=>{
 const f=await club();t.after(()=>f.db.close());
 const {rpc,q}=f;
 // Cleo never updates.
 await f.steps.open();
 await f.post(other,'Posted from the old app',10);
 await f.sign(reader,'Iris','Did you get to page ten?');
 const m=await f.schedule();
 const quiet=await f.old(other);
 for(const [u,line] of [[reader,'First from the bowl'],[host,'Second from the bowl']])assert.deepEqual(await f.night(u,m,'save',line),{state:'saved'});
 same(await f.old(other),quiet,'nobody’s bowl take makes a sound on the old phone');
 await rpc(other,'bookish_rsvp',[m,'yes']);
 for(const u of [host,reader])await rpc(u,'bookish_log_reading',[...f.key,300,true,false]);
 await q("update bookish_night.games set starts=now() where meeting=$1",[m]);
 // Three at the table, three cards, and Cleo's old phone isn't needed.
 const drawn=[];let c=await f.night(host,m,'draw');
 while(c.state==='card'){assert.deepEqual(Object.keys(c).sort(),['body','ref','state']);drawn.push(c.body);c=await f.night(host,m,'next',null,c.ref);}
 assert.equal(drawn.length,3);assert.ok(drawn.includes('First from the bowl')&&drawn.includes('Second from the bowl'));
 assert.ok(!drawn.some(x=>/Posted from the old app/.test(x)),'an old take never becomes a card');
 await f.night(host,m,'end');
 assert.doesNotMatch(JSON.stringify(await f.old(other)),/from the bowl|page ten/);
 assert.equal((await f.feed(other))[0].body,'Posted from the old app');
});

test('the one check to run after each step says exactly where things stand',async t=>{
 const f=await club();t.after(()=>f.db.close());
 await f.post(reader,'Anonymous',10);
 const check=async()=>{const [r]=await f.q((await sql('checks/club-night-go-live.sql')));return [r.new_app_ready,r.new_app_off,r.club_night_on,r.old_app_can_post,Number(r.old_takes_kept),Number(r.signed_bookmarks),r.tables_closed];};
 assert.deepEqual(await check(),[false,true,false,true,1,0,true]);
 await f.steps.half();assert.deepEqual(await check(),[false,false,false,true,1,0,true],'half open is neither ready nor off');
 await f.steps.open();assert.deepEqual(await check(),[true,false,true,true,1,0,true]);
 await f.sign(reader,'Iris','Signed');
 await f.steps.undoOpen();assert.deepEqual(await check(),[false,true,false,true,1,1,true]);
 await f.steps.open();await f.steps.close();assert.deepEqual(await check(),[true,false,true,false,1,1,true]);
 await f.steps.undoClose();assert.deepEqual(await check(),[true,false,true,true,1,1,true]);
});
