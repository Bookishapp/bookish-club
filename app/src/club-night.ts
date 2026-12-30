import {esc} from './domain.ts';
import {questions,view,type NightView,type Screen} from './club-night-views.ts';
import type {AccountClient} from './account.ts';
import './club-night.css';

type Meeting={id:string;starts_at:string;status:string};
type Home={role?:string;club:{id:string;name:string};current_book:{id:string;title:string}|null;meetings:Meeting[];members:unknown[]};
type Client=Pick<AccountClient,'rpc'|'user'|'signOut'>;
const duration=4*3600_000;
const phoneKey=(user:string)=>'bookish.table.'+user;
function device(user:string){
 const key=phoneKey(user);
 let id=localStorage.getItem(key);
 if(!id){id=crypto.randomUUID();localStorage.setItem(key,id);}
 return id;
}
export function nightLinks(home:Home){
 const links=home.meetings.filter(m=>m.status==='scheduled'&&Date.parse(m.starts_at)+duration>Date.now())
 .map(m=>{
  const d=new Date(m.starts_at);
  const day=d.toLocaleDateString('en-US',{weekday:'long'});
  const label=d.getTime()<=Date.now()?'Play club night':(home.members.length===2?'Signed surprise for ':'Write for ')+day;
  return `<button class="primary" data-night="${esc(m.id)}">${label} · ${d.toLocaleDateString('en-US',{month:'short',day:'numeric'})}</button>`;
 });
 return `<div class="community-card cn-meet-links">${links.join('')}<button class="text-button" data-night="questions">Just questions</button>
 <button class="text-button" data-night="returns">My returned takes</button></div>`;
}

// A local screen lock for passing the phone. No account credentials or cards in storage.
async function pinDigest(pin:string,salt:string){
 const enc=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',enc.encode(pin),'PBKDF2',false,['deriveBits']);
 const bytes=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:600000},key,256);
 return Array.from(new Uint8Array(bytes)).join('.');
}

export function openNight(home:Home,client:Client,id:string,onSignOut:()=>void=()=>{},onClose:()=>void=()=>{}){
 const user=client.user?.id||'';
 if(!user||document.getElementById('club-night'))return;
 const meeting=home.meetings.find(m=>m.id===id);
 const title=home.current_book?.title||'Club night';
 const pinKey=phoneKey(user)+'.lock';
 // Questions must still work if persistent storage is disabled.
 let volatilePin:string|null=null;
 const localSalt=crypto.randomUUID();
 function readPin(){try{return localStorage.getItem(pinKey)||volatilePin;}catch{return volatilePin;}}
 function storePin(hash:string){volatilePin=hash;try{localStorage.setItem(pinKey,hash);}catch{/* This play session only. */}}
 const dialog=document.createElement('dialog');
 dialog.id='club-night';dialog.setAttribute('aria-label','Book Club Night');
 document.body.append(dialog);dialog.showModal();
 let screen:Screen='waiting',previous:Screen='ready',pair=false,locked=false,safe=false;
 // Which bowl this screen is about. A new date or a new book makes a new one.
 let bowl:string|undefined;
 let ref:string|undefined,question=0,bookmark=0,epoch=0,pending='',pauseUntil=0;
 let deadline=0, timer=0;
 // Drafts and menu snapshots belong only to this account and meeting.
 let draft:string|undefined,writing=false,suspended=false;
 let current:Partial<NightView>={},snapshot:Partial<NightView>={};
 function forget(){
  draft=undefined;writing=false;suspended=false;snapshot={};current={};
 }
 function remember(){
  const field=dialog.querySelector('textarea');
  if(field)draft=field.value;
 }
 const alive=(n:number)=>{
  if(!dialog.open||epoch!==n)return false;
  if(client.user?.id!==user){if(locked)cover();else close();return false;}
  return !document.hidden;
 };
 function show(next:Screen,extra:Partial<NightView>={}){
  screen=next;current=extra;
  if(next!=='menu')snapshot={};
  dialog.innerHTML=view({screen,title,club:home.club.name,name:accountName(),date:new Date(meeting?.starts_at||Date.now()),
   pair,safe,question,writing,early:!!meeting&&Date.parse(meeting.starts_at)>Date.now(),hasBook:!!home.current_book,alone:home.members.length<2,host:home.role==='host',reporting:!!ref&&!safe&&previous==='card',...extra});
  dialog.scrollTop=0;
  dialog.querySelector('h1')?.focus({preventScroll:true});
 }
 function accountName(){
  const me=(home.members as {user_id:string;display_name:string}[]).find(m=>m.user_id===user);
  return me?.display_name||'Reader';
 }
 const rpc=(action:string,body?:string)=>client.rpc('bookish_club_night',{
  p_club:home.club.id,p_meeting:meeting?.id||null,p_action:action,p_phone:device(user),
  p_ref:ref||null,p_body:body||null,p_consent:['draw','next','check','report','block'].includes(action),p_bowl:bowl||null
 });
 function cover(event?:Event){
  if(!dialog.open)return;
  if(event&&(screen==='unlock'||(screen==='menu'&&previous==='unlock')))return;
  if(writing){
   if(client.user?.id!==user)return close();
   remember();epoch++;suspended=true;snapshot={};
   return show('waiting');
  }
  if(!locked&&screen!=='returns'&&screen!=='waiting'&&!(screen==='menu'&&previous==='returns'))return;
  epoch++;ref=undefined;pending='';safe=true;
  show('cover');
 }
 function restore(){
  if(!document.hidden&&suspended){
   suspended=false;void act('status');
  }
 }
 const hide=(event:Event)=>{if(document.hidden)cover(event);else restore();};
 function cutoff(){
  if(!writing)return;
  const left=Date.parse(meeting!.starts_at)-Date.now();
  if(left>0){timer=window.setTimeout(cutoff,Math.min(left,2147483647));return;}
  epoch++;forget();show('closed');
 }
 const resize=()=>{
  const vp=window.visualViewport;
  if(vp){dialog.style.height=vp.height+'px';dialog.style.top=vp.offsetTop+'px';}
 };
 function close(){
  epoch++;forget();window.clearTimeout(timer);dialog.replaceChildren();dialog.close();dialog.remove();
  document.removeEventListener('visibilitychange',hide);
  window.removeEventListener('pagehide',cover);
  window.removeEventListener('blur',cover);
  window.removeEventListener('focus',restore);
  window.removeEventListener('pageshow',restore);
  window.visualViewport?.removeEventListener('resize',resize);
  onClose();
 }
 function unlock(action:string){
  pending=action;
  show('unlock',{setup:!readPin()});
 }
 function questionsOnly(){
  forget();locked=true;safe=true;ref=undefined;question=0;show('hands');
 }
 async function act(action:string,verified=false){
  const n=++epoch;
  if(client.user?.id!==user){
   if(!locked||verified)return close();
   if(action!=='confirm'&&action!=='safe')return unlock('exit');
  }
  try{
   if(writing&&meeting&&Date.now()>=Date.parse(meeting.starts_at))return cutoff();
   if(action==='back'||action==='cancel'){
    if(screen==='unlock'&&!locked&&pending==='draw')return void act('status');
    if(screen==='menu')return void act('resume');
    if(locked){
     if(screen==='cover')return unlock('exit');
     return cover();
    }
    return close();
   }
   if(action==='forgot'&&screen==='unlock'){
    forget();show('waiting');
    // AccountClient drops its local session before remote logout completes.
    const signingOut=client.signOut();
    if(client.user)await signingOut;
    if(client.user)return unlock(pending);
    volatilePin=null;
    try{localStorage.removeItem(pinKey);}finally{close();onSignOut();}
    await signingOut;
    return;
   }
   if(action==='confirm'){
    const pin=dialog.querySelector('input')?.value||'';
    const saved=readPin();
    if(Date.now()<pauseUntil||!/^\d{6}$/.test(pin))return show('unlock',{setup:!saved,problem:'Wait a moment, then enter six digits.'});
    show('waiting');
    let salt:string=localSalt;
    try{salt=device(user);}catch{/* No persistent table in this session. */}
    const hash=await pinDigest(pin,salt);
    if(epoch!==n||!dialog.open||document.hidden)return;
    if(saved&&saved!==hash){pauseUntil=Date.now()+2000;return show('unlock',{problem:'That PIN didn’t match. Try again.'});}
    if(!saved)storePin(hash);
    return void act(pending,true);
   }
   if(action==='exit'&&verified)return close();
   if(action==='menu'){
    if(screen==='waiting')return cover();
    if(screen==='menu')return void act('resume');
    remember();
    snapshot=screen==='write'?{...current,body:draft}:current;
    previous=screen;return show('menu');
   }
   if(action==='resume'){
    if(screen==='menu')return show(previous,snapshot);
    if(locked&&!verified)return unlock('resume');
    action=id==='returns'?'returns':id==='questions'?'safe':'status';
   }
   if(action==='safe'){
    forget();
    if(!locked&&!verified&&!readPin())return unlock('safe');
    return questionsOnly();
   }
   if(action==='hands'||action==='more'){
    question=action==='hands'?0:(question+1)%questions.length;
    return show('hands');
   }
   if(action==='around'&&safe){question=(question+1)%questions.length;return show('pass');}
   if(action==='pass'&&safe){question=0;return show('pass');}
   if(action==='around'){question++;return show('pass',{turn:question});}
   if(action==='end'){
    if(locked&&!verified)return unlock('end');
    if(meeting&&(deadline||Date.parse(meeting.starts_at)<=Date.now())&&client.user?.id===user){
     show('waiting');
     try{await rpc('end');}catch{if(epoch===n){locked=false;show('error',{problem:'Couldn’t end the bowl. Try again, or go back to Club. It closes automatically after four hours.'});}return;}
    }
    if(epoch===n)close();
    return;
   }
   if((action==='returns'||action==='draw'&&!locked)&&!verified)return unlock(action);
   if(action==='save'){
    const field=dialog.querySelector('textarea')!;
    if(!field.value.trim()){field.required=true;field.value='';field.reportValidity();return;}
   }
   remember();
   const text=action==='save'?draft:undefined;
   const existing=!!dialog.querySelector('[data-play=withdraw]');
   show('waiting');
   if(action==='pass'){
    if((await rpc('check')).state!=='playing'){if(alive(n))questionsOnly();return;}
    if(!alive(n))return;
    question=0;
    // The companion migration takes (uuid, text, int). The catalog key is text.
    const rows=await client.rpc('bookish_my_bookmarks',{p_club_id:home.club.id,p_book_id:home.current_book?.id,p_limit:30}).catch(error=>{
     if(error?.status===404||error?.code==='PGRST202')return [];
     throw error;
    });
    if(!alive(n))return;
    if(!Array.isArray(rows))throw Error('Invalid bookmark response');
    if(!rows.length)return show('pass');
    const row=rows[bookmark++%rows.length];
    if((await rpc('check')).state!=='playing'){if(alive(n))questionsOnly();return;}
    if(alive(n))show('pass',{body:row.body,page:row.page});
    return;
   }
   const r=await rpc(action,text);
   if(!alive(n))return;
   if(!['write','revise'].includes(r.state))forget();
   if(r.state==='returns')return show('returns',{lines:r.lines});
   if(r.state==='write'||r.state==='ready'){
    if(!meeting||r.book!==home.current_book?.id||Date.parse(r.starts)!==Date.parse(meeting.starts_at)){forget();return show('moved');}
    // Words written for another bowl never carry over, even if the date looks the same.
    if(bowl&&bowl!==r.bowl){forget();return show('moved');}
    bowl=r.bowl;pair=r.pair;
    window.clearTimeout(timer);
    if(r.state==='ready'){
     deadline=Date.parse(r.starts)+duration;
     timer=window.setTimeout(cover,Math.max(0,deadline-Date.now()));
     return show('ready');
    }
    writing=true;cutoff();
    if(!writing)return;
    const mine=await rpc('mine');
    if(!alive(n))return;
    if(mine.state!=='write'){forget();return show('closed');}
    return show('write',{body:draft??mine.body,saved:!!mine.body});
   }
   if(r.state==='revise')return show('write',{body:text,saved:existing,problem:'Keep it about the book. Leave out names and contact details.'});
   if(r.state==='card'){
    locked=true;safe=false;ref=r.ref;
    return show('card',{body:r.body,signature:r.signature});
   }
   if(r.state==='hands'){ref=undefined;locked=true;safe=false;question=0;return show('hands');}
   if(['saved','withdrawn','closed','moved'].includes(r.state))return show(r.state);
   if(locked)return questionsOnly();
   show('safe');
  }catch{
   if(!dialog.open||epoch!==n)return;
   if(client.user?.id!==user&&!locked)return close();
   if(action==='pass')return show('error',{bookmarkError:true});
   ref=undefined;safe=true;show('error');
  }
 }
 dialog.onclick=e=>{
  const action=(e.target as Element).closest('button')?.dataset.play;
  if(action)void act(action);
 };
 dialog.oncancel=e=>{e.preventDefault();void act('back');};
 dialog.onkeydown=e=>{if(e.key==='Enter'&&screen==='unlock'&&e.target instanceof HTMLInputElement)void act('confirm');};
 document.addEventListener('visibilitychange',hide);
 window.addEventListener('pagehide',cover);
 window.addEventListener('blur',cover);
 window.addEventListener('focus',restore);
 window.addEventListener('pageshow',restore);
 window.visualViewport?.addEventListener('resize',resize);resize();
 void act(meeting?'status':id==='returns'?'returns':'safe');
}
