import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture,host,reader,other,outside} from './helpers/tea-db.mjs';

test('Friday, from the authenticated phones and the private operator',async t=>{
 // The earlier thought is posted before the update, the way a real one was.
 const f=await fixture({beforeBookmarks:true});
 t.after(()=>f.db.close());
 const {q,club,rpc,as}=f;
 const prior=await f.post(reader,'Earlier anonymous thought',210);
 for(const n of ['20261231000100_bookish_bookmarks','20261231000200_bookish_club_night'])
  await f.db.exec(await readFile('supabase/migrations/'+n+'.sql','utf8'));
 await t.test('old anonymous Tea is preserved and never becomes a card',async()=>{
  const raw=()=>q('select * from bookish_takes where id=$1',[prior.id]);
  const copy=await raw();
  const m=await rpc(host,'bookish_schedule_meeting',[club,new Date().toISOString(),'Friday','Home',100]);
  assert.deepEqual(await rpc(host,'bookish_club_night',[club,m,'draw',crypto.randomUUID(),null,null,true]),{state:'safe'});
  assert.deepEqual(await raw(),copy);
  assert.deepEqual(await q('select * from bookish_night.notes'),[]);
  assert.deepEqual(await q('select * from bookish_night.cards'),[]);
 });
 const phone=crypto.randomUUID(), second=crypto.randomUUID(), users=[host,reader,other];
 const schedule=()=>rpc(host,'bookish_schedule_meeting',[club,new Date(Date.now()+86400000).toISOString(),'Friday','Home',100]);
 // Move the private deadline only, as operator. Rescheduling a real meeting voids it.
 const start=(m,h=0)=>q("update bookish_night.games set starts=now()-make_interval(hours=>$2) where meeting=$1",[m,h]);
 const call=async(u,m,a='status',body=null,ref=null,device=phone,yes=true)=>rpc(u,'bookish_club_night',[club,m,a,device,ref,body,yes,await f.bowl(m)]);
 const log=(u,finished=true)=>rpc(u,'bookish_log_reading',[club,'fourth-wing',finished?210:80,finished,false]);
 const quiet=async(u,m)=>[await rpc(u,'bookish_club_home',[club]),await rpc(u,'bookish_meeting_detail',[m]),
  await rpc(u,'bookish_notifications',[50,0]),await f.feed(u),await rpc(u,'bookish_my_content_filters'),
  await rpc(u,'bookish_message_card',['meeting',m]),await call(u,m),...(u===host?[await as(u,'select * from bookish_host_reports($1)',[club])]:[])];
 const safe={state:'safe'};
 const returns=async u=>(await call(u,null,'returns')).lines;
 const leave=u=>q('delete from bookish_members where user_id=$1 and club_id=$2',[u,club]);
 const join=async u=>rpc(u,'bookish_redeem_invite',[await rpc(host,'bookish_create_invite',[club,10,7])]);
 const save=async(u,m,line)=>assert.deepEqual(await call(u,m,'save',line),{state:'saved'});
 async function run(n,writers){
  const m=await schedule();
  await rpc(reader,'bookish_rsvp',[m,'yes']);
  const before=[];
  for(const u of users)before.push(await quiet(u,m));
  for(const u of users.slice(0,writers)){
   await save(u,m,'First thought');
   await save(u,m,'Opinion '+users.indexOf(u));
  }
  for(const [i,u] of users.entries()){
   assert.deepEqual(await quiet(u,m),before[i]);
   assert.deepEqual(await call(u,m,'mine'),{state:'write',pair:false,body:i<writers?'Opinion '+i:null});
   assert.deepEqual(await call(u,m,'draw'),safe);
  }
  await start(m);
  assert.deepEqual(await call(reader,m,'save','Late'),{state:'closed'});
  assert.deepEqual(await call(host,m,'draw',null,null,phone,false),safe);
  const dealt=[];
  let c=await call(reader,m,'draw');
  for(const u of users)if(u!==reader){
   assert.deepEqual(await call(u,m,'draw'),safe);
   assert.deepEqual(await call(u,m,'mine'),{state:'closed'});
   assert.deepEqual(await quiet(u,m).then(r=>r.slice(0,6)),before[users.indexOf(u)].slice(0,6));
  }
  while(c.state==='card'){
   assert.deepEqual(Object.keys(c).sort(),['body','ref','state']);
   assert.ok(!users.some(id=>JSON.stringify(c).includes(id)));
   assert.deepEqual(await call(reader,m,'draw'),c);
   assert.deepEqual(await call(reader,m,'draw',null,null,second),safe);
   assert.deepEqual(await call(host,m,'next',null,c.ref),safe);
   dealt.push(c.body);
   c=await call(reader,m,'next',null,c.ref);
  }
  assert.equal(c.state,'hands');assert.equal(dealt.length,n);
  assert.deepEqual(dealt.filter(x=>x.startsWith('Opinion')).sort(),users.slice(0,writers).map((_,i)=>'Opinion '+i));
  await call(reader,m,'end');
  assert.deepEqual(await call(reader,m,'draw'),safe);
  for(const u of users)assert.deepEqual(await returns(u),[]);
 }
 for(const table of ['games','notes','returns','cards','safety','blocks','reports'])
  await assert.rejects(as(host,'select * from bookish_night.'+table),/permission/i);
 await assert.rejects(call(outside,await schedule()),/club|join/i);
 assert.equal((await q('select count(*)::int n from bookish_night.prompts'))[0].n,30);
 await t.test('two, signatures only, both finished, one empty',async()=>{
  await leave(other);
  const m=await schedule();
  await q("update bookish_profiles set display_name='Iris' where id=$1",[reader]);
  const before=await quiet(host,m);
  assert.equal((await call(reader,m)).pair,true);
  await save(reader,m,'The house was worth it.');
  assert.deepEqual(await quiet(host,m),before);
  await start(m);await log(host);
  assert.deepEqual(await call(host,m,'draw'),safe);
  await log(reader);
  const a=await call(host,m,'draw'),b=await call(host,m,'next',null,a.ref);
  assert.deepEqual([a.signature,b.signature].sort(),['Bookish','Iris']);
  assert.equal([a,b].find(x=>x.signature==='Iris').body,'The house was worth it.');
  await call(host,m,'end');await join(other);await log(other);
 });
 await t.test('three, same count with two, one, and zero writers',async()=>{
  for(const n of [2,1,0])await run(3,n);
 });
 await t.test('eight, full and partial',async()=>{
  for(let i=0;i<5;i++){
   const u=crypto.randomUUID();users.push(u);
   await q(`insert into auth.users(id,email,raw_app_meta_data) values($1,$2,'{"app":"bookish"}')`,[u,'guest'+i+'@example.test']);
   await rpc(u,'bookish_accept_terms',['2026-10-15',true]);await join(u);await log(u);
  }
  await run(8,2);await run(8,8);
 });
 await t.test('ninth, withdrawn finish, restart, and no unread return',async()=>{
  const m=await schedule();await save(host,m,'Never return');await join(outside);await log(outside);
  await start(m);await log(other,false);
  for(const u of [outside,other])assert.deepEqual(await call(u,m,'draw'),safe);
  const first=await call(reader,m,'draw');assert.equal(first.state,'card');
  assert.deepEqual(await call(outside,m,'draw'),safe);
  await log(reader,false);
  assert.deepEqual(await call(reader,m,'draw'),safe);
  assert.deepEqual(await call(reader,m,'next',null,first.ref),safe);
  await log(reader);assert.deepEqual(await call(reader,m,'draw'),first);
  await start(m,4);assert.equal((await call(reader,m,'draw')).state,'closed');
  assert.deepEqual(await returns(host),[]);await leave(outside);
 });
 for(const [field,title,place,stop] of [
  ['location','Friday','Home, buzz 4B',100],['title','New title','Home',100],['stop page','Friday','Home',112]
 ])await t.test(field+' edit preserves writing',async()=>{
  const m=await schedule();await save(reader,m,'First draft');
  const {starts}=await call(host,m);
  await rpc(host,'bookish_edit_meeting',[m,starts,title,place,stop,false]);
  assert.equal((await call(reader,m,'mine')).body,'First draft');
  await save(reader,m,'Second draft');await call(reader,m,'withdraw');
 });
 await t.test('withdraw, cancel, expiry, edit, and departure',async()=>{
  const expected=[];
  for(const a of ['cancel','expire','edit','leave']){
   const m=await schedule();await save(host,m,'Temporary');await call(host,m,'withdraw');
   assert.equal((await call(host,m,'mine')).body,null);
   await save(reader,m,'Private '+a);expected.push('Private '+a);
   if(a==='cancel'||a==='edit')await rpc(host,'bookish_edit_meeting',[m,new Date(Date.now()+86400000).toISOString(),'Edited','Home',null,a==='cancel']);
   else if(a==='leave')await leave(users[7]);
   else await start(m,5);
   for(const u of users.slice(0,a==='leave'?7:8))assert.deepEqual((await returns(u)).sort(),u===reader?[...expected].sort():[]);
   assert.deepEqual(await call(host,m,'draw'),safe);
  }
 });
 await t.test('unfinished safe end, cancelled open deck, and signature isolation',async()=>{
  const m=await schedule();
  await save(host,m,'Unopened words');await start(m);
  assert.deepEqual(await call(other,m,'draw'),safe);
  assert.equal((await call(reader,m)).state,'ready');
  await call(other,m,'end',null,null,second);
  assert.deepEqual(await returns(host),[]);
  assert.equal((await call(reader,m,'draw')).state,'card');
  await call(reader,m,'end');
  const idle=await schedule();await save(host,idle,'Unopened words');await start(idle);
  await call(other,idle,'end');await start(idle,5);
  assert.deepEqual(await returns(host),['Unopened words']);
  assert.deepEqual(await returns(other),[]);
  const b=await schedule();await save(host,b,'No replay');await start(b);
  const card=await call(reader,b,'draw');
  assert.equal(card.state,'card');
  assert.deepEqual(await call(host,b,'end'),safe);
  assert.deepEqual(await call(reader,b,'end',null,null,second),safe);
  assert.deepEqual(await call(reader,b,'draw'),card);
  await rpc(host,'bookish_edit_meeting',[b,new Date().toISOString(),'Friday','Home',null,true]);
  assert.deepEqual(await call(reader,b,'draw'),safe);
  assert.deepEqual(await returns(host),['Unopened words']);
  for(const table of ['notes','games','cards'])assert.equal((await q('select * from bookish_night.'+table+' where meeting=$1',[b])).length,0);
 });
 await t.test('report, existing blocks, and a new conflict',async()=>{
  const m=await schedule();await save(reader,m,'Skip this');
  await q('insert into bookish_private.actor_blocks values($1,$2)',[other,reader]);
  await start(m);
  const c=await call(host,m,'draw');
  assert.equal((await q('select * from bookish_night.cards where body=$1',['Skip this'])).length,0);
  const before=await as(host,'select * from bookish_host_reports($1)',[club]);
  assert.equal((await call(host,m,'report',null,c.ref)).state,'card');
  assert.deepEqual(await as(host,'select * from bookish_host_reports($1)',[club]),before);
  assert.equal((await q('select evidence from bookish_night.reports'))[0].evidence,c.body);
  await q('insert into bookish_private.actor_blocks values($1,$2)',[host,other]);
  assert.deepEqual(await call(host,m,'draw'),safe);
  const b=await schedule();await save(users[4],b,'Block this');await start(b);
  let card=await call(host,b,'draw');
  while(card.state==='card'&&card.body!=='Block this')card=await call(host,b,'next',null,card.ref);
  assert.equal(card.body,'Block this');
  const filters=await rpc(host,'bookish_my_content_filters');
  assert.deepEqual(await call(host,b,'block',null,card.ref),safe);
  assert.deepEqual(await rpc(host,'bookish_my_content_filters'),filters);
  assert.deepEqual(await call(host,b,'draw'),safe);
  assert.equal((await q('select count(*)::int n from bookish_night.blocks'))[0].n,1);
  const next=await schedule();await save(users[4],next,'Still hidden');await start(next);
  assert.equal((await call(reader,next,'draw')).state,'card');
  assert.equal((await q('select * from bookish_night.cards where body=$1',['Still hidden'])).length,0);
  await call(reader,next,'end');
  const last=await schedule();await start(last);
  const filler=await call(reader,last,'draw');
  assert.deepEqual(await call(reader,last,'block',null,filler.ref),safe);
  assert.deepEqual(await call(reader,last,'draw'),safe);
 });
});

test('idle nights put themselves away when anybody signs in or the reminder worker runs',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const {q,club,rpc}=f,phone=crypto.randomUUID();
 const night=async(u,m,a,body=null,ref=null)=>rpc(u,'bookish_club_night',[club,m,a,phone,ref,body,true,await f.bowl(m)]);
 const make=async line=>{const m=await rpc(host,'bookish_schedule_meeting',[club,new Date(Date.now()+86400000).toISOString(),'Friday','Home',null]);
  assert.deepEqual(await night(reader,m,'save',line),{state:'saved'});return m;};
 const age=(m,minutes)=>q('update bookish_night.games set starts=now()-make_interval(mins=>$2) where meeting=$1',[m,minutes]);
 const left=async m=>(await q('select 1 from bookish_night.games where meeting=$1',[m])).length;
 const returned=async()=>(await q('select body from bookish_night.returns order by body')).map(x=>x.body);
 const signIn=()=>f.service('bookish_auth_throttle',['hash@example.test','address','refresh']);
 for(const u of [host,reader,other])await rpc(u,'bookish_log_reading',[club,'fourth-wing',210,true,false]);
 const young=await make('Still tonight'),idle=await make('Never drawn'),played=await make('Drawn already');
 await age(young,239);await age(idle,241);await age(played,10);
 let c=await night(host,played,'draw');assert.equal(c.state,'card');await age(played,241);
 // Playing any other night does not wait on this either.
 assert.equal(await signIn(),true);
 assert.deepEqual([await left(young),await left(idle),await left(played)],[1,0,0]);
 assert.deepEqual(await returned(),['Never drawn'],'an opened bowl returns nothing, not even unread cards');
 for(const n of ['notes','cards','safety'])assert.equal((await q('select * from bookish_night.'+n+(n==='safety'?'':' where meeting in ($1,$2)'),n==='safety'?[]:[idle,played])).length,0,n);
 await signIn();assert.deepEqual(await returned(),['Never drawn'],'a second sweep changes nothing');
 await age(young,241);assert.deepEqual(await f.service('bookish_claim_reminders'),[]);
 assert.equal(await left(young),0);assert.deepEqual(await returned(),['Never drawn','Still tonight']);
 // Trouble in the sweep never blocks a sign-in or a reminder.
 const stuck=await make('Wait for me');await age(stuck,241);
 await f.db.exec('alter table bookish_night.returns rename to away');
 assert.equal(await signIn(),true);assert.deepEqual(await f.service('bookish_claim_reminders'),[]);
 await f.db.exec('alter table bookish_night.away rename to returns');
 assert.equal(await left(stuck),1);await signIn();assert.equal(await left(stuck),0);
 for(const u of [host,other])assert.deepEqual((await rpc(u,'bookish_club_night',[club,null,'returns'])).lines,[]);
 assert.equal((await rpc(reader,'bookish_club_night',[club,null,'returns'])).lines.length,3);
});
test('a new time is a new bowl, a date can come before the book, and a pair gets unopened words back',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const {q,rpc}=f,phone=crypto.randomUUID();
 const at=days=>new Date(Date.now()+days*86400000).toISOString();
 const night=async(u,c,m,a,body=null)=>rpc(u,'bookish_club_night',[c,m,a,phone,null,body,true,await f.bowl(m)]);
 const lines=async(u,c)=>(await night(u,c,null,'returns')).lines;
 const m=await rpc(host,'bookish_schedule_meeting',[f.club,at(2),'Friday','Home',null]);
 await night(reader,f.club,m,'save','For the first Friday');
 // Somebody who joins afterward can't write until the host picks a new time.
 await rpc(outside,'bookish_redeem_invite',[await rpc(host,'bookish_create_invite',[f.club,10,7])]);
 assert.deepEqual(await night(outside,f.club,m,'status'),{state:'safe'});
 await rpc(host,'bookish_edit_meeting',[m,at(3),'Friday','Home',null,false]);
 assert.deepEqual(await lines(reader,f.club),['For the first Friday']);
 assert.equal((await night(reader,f.club,m,'mine')).body,null,'nothing moves across by itself');
 assert.equal((await night(outside,f.club,m,'status')).state,'write');
 await night(reader,f.club,m,'save','For the second Friday');
 await rpc(host,'bookish_edit_meeting',[m,at(4),'Friday','Home',null,false]);
 assert.deepEqual((await lines(reader,f.club)).sort(),['For the first Friday','For the second Friday']);
 for(const u of [host,other,outside])assert.deepEqual(await lines(u,f.club),[]);
 // A new pair picks the date first and the book second.
 const two=await rpc(host,'bookish_create_club',['Two','Austin','TX']);
 await rpc(reader,'bookish_redeem_invite',[await rpc(host,'bookish_create_invite',[two,10,7])]);
 const d=await rpc(host,'bookish_schedule_meeting',[two,at(2),'Friday','Home',null]);
 assert.deepEqual(await night(reader,two,d,'status'),{state:'safe'});
 await rpc(host,'bookish_set_current_book',[two,'yellowface']);
 const s=await night(reader,two,d,'status');assert.deepEqual([s.state,s.pair],['write',true]);
 await night(reader,two,d,'save','A surprise for Mina');
 await q("update bookish_night.games set starts=now()-interval '5 hours' where meeting=$1",[d]);
 assert.deepEqual(await lines(host,two),[]);assert.deepEqual(await lines(reader,two),['A surprise for Mina']);
});
test('deleting an account takes its words along and hands everybody else theirs back',async t=>{
 const f=await fixture();t.after(()=>f.db.close());
 const {q,rpc,club}=f;
 const m=await rpc(host,'bookish_schedule_meeting',[club,new Date(Date.now()+86400000).toISOString(),'Friday','Home',null]);
 for(const [u,line] of [[reader,'Going away'],[other,'Staying put']])await rpc(u,'bookish_club_night',[club,m,'save',null,null,line,false,await f.bowl(m)]);
 await f.bookmark(reader,'A signed goodbye',10);
 await q('delete from auth.users where id=$1',[reader]);
 assert.deepEqual((await q('select writer,body from bookish_night.returns')),[{writer:other,body:'Staying put'}]);
 for(const n of ['notes','games','safety','cards'])assert.deepEqual(await q('select * from bookish_night.'+n),[]);
 assert.deepEqual(await q("select 1 from bookish_takes where not anonymous"),[]);
});

// A phone that remembers which bowl it opened, the way the app does.
async function table(options){
 const f=await fixture(options),{rpc,club}=f,phone=crypto.randomUUID();
 const at=days=>new Date(Date.now()+days*86400000).toISOString();
 return {...f,phone,at,
  night:(u,m,a,bowl=null,body=null,c=club)=>rpc(u,'bookish_club_night',[c,m,a,phone,null,body,true,bowl]),
  schedule:(days=2,c=club)=>rpc(host,'bookish_schedule_meeting',[c,at(days),'Friday','Home',null]),
  move:(m,days)=>rpc(host,'bookish_edit_meeting',[m,at(days),'Friday','Home',null,false]),
  leave:u=>f.q('delete from bookish_members where user_id=$1 and club_id=$2',[u,club]),
  join:async(u,c=club)=>rpc(u,'bookish_redeem_invite',[await rpc(host,'bookish_create_invite',[c,10,7])])};
}
test('words written for one bowl never land in the next, even when three become a pair',async t=>{
 const f=await table();t.after(()=>f.db.close());
 const {q,night}=f,moved={state:'moved'};
 await q("update bookish_profiles set display_name='Iris' where id=$1",[reader]);
 const m=await f.schedule(),anonymous=await night(reader,m,'status');
 assert.deepEqual([anonymous.state,anonymous.pair],['write',false]);
 await f.leave(other);
 assert.deepEqual(await night(reader,m,'save',anonymous.bowl,'Nobody will know it was me'),{state:'closed'});
 await f.move(m,3);
 // The very same save, sent again.
 for(const [action,body] of [['save','Nobody will know it was me'],['withdraw',null]])for(const bowl of [anonymous.bowl,null])
  assert.deepEqual(await night(reader,m,action,bowl,body),moved);
 assert.deepEqual(await q('select * from bookish_night.notes'),[]);
 const signed=await night(reader,m,'status');
 assert.equal(signed.pair,true);assert.notEqual(signed.bowl,anonymous.bowl);
 assert.deepEqual(await night(reader,m,'save',signed.bowl,'Signed on purpose'),{state:'saved'});
 for(const u of [host,reader])await f.rpc(u,'bookish_log_reading',[f.club,'fourth-wing',210,true,false]);
 await q('update bookish_night.games set starts=now() where meeting=$1',[m]);
 assert.deepEqual(await night(host,m,'draw',anonymous.bowl),moved);
 assert.deepEqual(await q('select * from bookish_night.cards'),[]);
 assert.equal((await q('select opened,player from bookish_night.games'))[0].opened,false,'a stale draw claims nothing');
 const ready=await night(host,m,'status');assert.deepEqual([ready.state,ready.bowl],['ready',signed.bowl]);
 assert.equal((await night(host,m,'draw',ready.bowl)).state,'card');
 assert.deepEqual((await q("select body,signature from bookish_night.cards where signature='Iris'")),[{body:'Signed on purpose',signature:'Iris'}]);
 assert.doesNotMatch(JSON.stringify(await q('select body from bookish_night.cards')),/Nobody will know/);
});
test('the same people on a new date, or the same date with a new book, is still a new bowl',async t=>{
 const f=await table();t.after(()=>f.db.close());
 const {night}=f,m=await f.schedule(),first=await night(reader,m,'status');
 await night(reader,m,'save',first.bowl,'For the first Friday');
 await f.move(m,3);
 assert.deepEqual(await night(reader,m,'save',first.bowl,'Edited for the first Friday'),{state:'moved'});
 assert.deepEqual(await night(reader,m,'withdraw',first.bowl),{state:'moved'});
 const second=await night(reader,m,'status');
 assert.equal(second.pair,false);assert.notEqual(second.bowl,first.bowl);
 assert.equal((await night(reader,m,'mine')).body,null);
 assert.deepEqual((await night(reader,null,'returns')).lines,['For the first Friday']);
 assert.deepEqual(await night(reader,m,'save',second.bowl,'For the second Friday'),{state:'saved'});
 // A place edit keeps the bowl. A new book doesn't.
 await f.rpc(host,'bookish_edit_meeting',[m,second.starts,'Friday','The porch',null,false]);
 assert.equal((await night(reader,m,'status')).bowl,second.bowl);
 await f.rpc(host,'bookish_finish_book',[f.club,'fourth-wing']);await f.rpc(host,'bookish_set_current_book',[f.club,'yellowface']);
 assert.deepEqual(await night(reader,m,'save',second.bowl,'About the last book'),{state:'moved'});
 const third=await night(reader,m,'status');assert.deepEqual([third.state,third.book],['write','yellowface']);
});
test('the people are taken down with the date, not with the book',async t=>{
 const f=await table();t.after(()=>f.db.close());
 const {night,rpc,q}=f,safe={state:'safe'};
 await q("update bookish_profiles set display_name='Iris' where id=$1",[reader]);
 const two=await rpc(host,'bookish_create_club',['Two','Austin','TX']);await f.join(reader,two);
 const go=(u,m,a,bowl,body)=>night(u,m,a,bowl,body,two);
 const m=await f.schedule(2,two);await f.join(other,two);
 await rpc(host,'bookish_set_current_book',[two,'yellowface']);
 const s=await go(reader,m,'status');assert.deepEqual([s.state,s.pair],['write',true]);
 assert.deepEqual(await go(other,m,'status'),safe);
 for(const bowl of [s.bowl,null])assert.deepEqual(await go(other,m,'save',bowl,'Let me in'),{state:'closed'});
 assert.deepEqual(await go(reader,m,'save',s.bowl,'Just for Mina'),{state:'saved'});
 // Another book keeps the same two people.
 await rpc(host,'bookish_finish_book',[two,'yellowface']);await rpc(host,'bookish_set_current_book',[two,'fourth-wing']);
 assert.equal((await go(reader,m,'status')).pair,true);assert.deepEqual(await go(other,m,'status'),safe);
 // Only a new date takes a new list.
 await f.move(m,4);
 for(const u of [host,reader,other]){const r=await go(u,m,'status');assert.deepEqual([r.state,r.pair],['write',false]);}
 // Somebody leaves. A new book can't bring that bowl back, and a new date can.
 await q('delete from bookish_members where user_id=$1 and club_id=$2',[other,two]);
 await rpc(host,'bookish_finish_book',[two,'fourth-wing']);await rpc(host,'bookish_set_current_book',[two,'yellowface']);
 assert.deepEqual(await go(reader,m,'status'),safe);
 await f.move(m,5);assert.equal((await go(reader,m,'status')).pair,true);
 // A cancelled or long gone night leaves no list behind.
 await rpc(host,'bookish_edit_meeting',[m,f.at(5),'Friday','Home',null,true]);
 assert.deepEqual(await q('select * from bookish_night.rosters'),[]);
 const old=await f.schedule(2,two);await q("update bookish_night.rosters set starts=now()-interval '5 hours' where meeting=$1",[old]);
 await go(reader,null,'returns');assert.deepEqual(await q('select * from bookish_night.rosters'),[]);
});
test('a date from before the update, and a date somebody left, both open again with a new time',async t=>{
 const f=await table({beforeBookmarks:true});t.after(()=>f.db.close());
 const {night}=f,early=await f.schedule();await f.join(outside);
 for(const n of ['20261231000100_bookish_bookmarks','20261231000200_bookish_club_night'])await f.db.exec(await readFile('supabase/migrations/'+n+'.sql','utf8'));
 for(const u of [host,reader,other,outside])assert.deepEqual(await night(u,early,'status'),{state:'safe'});
 // Not even a new book opens it, because nobody took down who was there.
 await f.rpc(host,'bookish_finish_book',[f.club,'fourth-wing']);await f.rpc(host,'bookish_set_current_book',[f.club,'yellowface']);
 assert.deepEqual(await night(reader,early,'status'),{state:'safe'});
 await f.move(early,3);
 const open=await night(reader,early,'status');assert.equal(open.state,'write');
 await night(reader,early,'save',open.bowl,'Iris was here from the start');
 await f.leave(outside);
 assert.deepEqual(await night(reader,early,'status'),{state:'safe'});
 assert.deepEqual((await night(reader,null,'returns')).lines,['Iris was here from the start'],'the message points here, and it’s here');
 await f.move(early,4);
 for(const u of [host,reader,other])assert.equal((await night(u,early,'status')).state,'write');
});
