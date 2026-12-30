import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,host,reader,other,outside} from './helpers/tea-db.mjs';

test('Friday, from the authenticated phones and the private operator',async t=>{
 const f=await fixture();
 t.after(()=>f.db.close());
 const {q,club,rpc,as}=f;
 await t.test('old anonymous Tea is preserved and never becomes a card',async()=>{
  const prior=await f.post(reader,'Earlier anonymous thought',210);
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
 const call=(u,m,a='status',body=null,ref=null,device=phone,yes=true)=>rpc(u,'bookish_club_night',[club,m,a,device,ref,body,yes]);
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
