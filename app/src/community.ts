import { nightLinks, openNight } from './club-night.ts';
import { bookSwitch } from './book-switch.ts';
import { clubError } from './club-errors.ts';
import { AccountClient } from './account.ts';
import { esc } from './domain.ts';
import { art, icon, spot } from './design.ts';
import './community.css';
import { requestJSON, requestText, shareClub, shareCard, isShareCancellation, saveCalendarFile, MessageCards, isNative, isIOS, shareBookSuggestion } from './native.ts';
import { rememberBook, serverBook, findBook, clearSelectedBooks } from './data.ts';
import { bookPicker, bindBookPickers } from './book-picker.ts';
import { bookCover, classicBooks } from './book-cover.ts';
import { canSign, signed, takePayload, takeCard, ReadingRequest, messageLink, uuid } from './tea.ts';
import type { CardKind, Take, Reading, ClubNotification } from './tea.ts';
import { sealedView, sealedCardView } from './sealed.ts';
import type { Sealed } from './sealed.ts';
import { teaView, readingView, composerView, logView, notificationsView } from './tea-views.ts';
import './tea.css';
import { ratingLabel, loadLibrary as fetchLibrary, loadRecommendations as fetchRecommendations, saveBookRating, actOnRating } from './library.ts';
import { menuView, privacyView, ratingView, shelfView, recommendationsView, widgetsView } from './v3-views.ts';
import { appAsset } from './paths.ts';
import { loadAnonymousVote } from './votes.ts';
import type { AnonymousVote } from './votes.ts';
const base='https://tkrsrnlasinmlftkcufi.supabase.co';
let publicKey=import.meta.env.VITE_BOOKISH_PUBLISHABLE_KEY||import.meta.env.VITE_BOOKISH_ANON_KEY||'sb_publishable_F-QcIZM0MFy5ovyrn_rIVg_fwe-7mTd';
const client=new AccountClient(async(path,body,token,method='POST')=>{
 const headers={...(token?{Authorization:`Bearer ${token}`} :{}),...(publicKey?{apikey:publicKey}:{})};
 const response=await (path.startsWith('/functions/v1/bookish-meeting-calendar?')?requestText(base+path,headers):requestJSON(base+path,{method,body,headers})).catch(()=>{throw Error(clubError(0,null));});
 if(response.data?.public_key)publicKey=response.data.public_key;
 if(!response.ok||response.data?.ok===false){
  const auth=path.includes('bookish-auth');
  const message=!auth?clubError(response.status,response.data?.message):
   response.status===429||response.data?.error==='rate_limited'?'A few too many tries. Let this settle, then request a fresh code.':
   body?.action==='start'&&response.status===503?'Email codes are not available right now. Try again soon.':
   'We could not complete sign-in. Check your code and connection, then try again.';
  throw Object.assign(Error(message),{status:response.status});
 }
 return response.data;
},()=>Date.now(),clearSelectedBooks);
type Page='auth'|'terms'|'create'|'invite'|'home'|'settings'|'delete'|'report'|'pending'|'approved'|'started'|'winner'|'meeting'|'profile'|'blocked'|'composer'|'thread'|'log'|'notifications'|'card'|'message'|'menu'|'privacy'|'rating'|'shelf'|'recommendations'|'widgets'|'sealed';
type Home={club:any;role:string;current_book:any;members:any[];meetings:any[];votes:any[]};
type Draft=Record<string,string|string[]|boolean>;
let joinContext:{name?:string;host?:string}={};
let winnerVote:any=null;
let widgetIntent:string|null=null;
let library:any=null,recommendations:any[]=[],libraryError='',ratingBook:any=null;
let calendarMonth=new Date();
// Device-only presentation history is optional. Storage failures must not block the app.
const readLocal=(key:string)=>{try{return localStorage.getItem(key);}catch{return null;}};
const writeLocal=(key:string,value:string)=>{try{localStorage.setItem(key,value);}catch{/* The flow still works without presentation history. */}};
const pendingKey=()=>`bookish-pending-clubs:${client.user?.id||'guest'}`;
const pendingByUser=new Map<string,string[]>();
function readPending():string[]{const key=pendingKey();if(pendingByUser.has(key))return [...pendingByUser.get(key)!];let pending:string[]=[];try{const value:unknown=JSON.parse(readLocal(key)||'[]');if(Array.isArray(value)&&value.every(id=>typeof id==='string'))pending=value;}catch{/* Corrupt presentation history starts fresh. */}pendingByUser.set(key,[...pending]);return pending;}
let pendingClubs:string[]=[];
function persistPending(){pendingByUser.set(pendingKey(),[...pendingClubs]);writeLocal(pendingKey(),JSON.stringify(pendingClubs));}
const momentKey=(kind:string,id:string)=>`bookish-moment:${client.user?.id}:${kind}:${id}`;
const seenMomentKeys=new Set<string>();
const hasSeen=(kind:string,id:string)=>seenMomentKeys.has(momentKey(kind,id))||readLocal(momentKey(kind,id))==='seen';
const markSeen=(kind:string,id:string)=>{const key=momentKey(kind,id);seenMomentKeys.add(key);writeLocal(key,'seen');};
let drafts:Record<string,Draft>={};
let authResume:{page:Page;club:string|null;tab:typeof tabHome;editing?:any;thread?:{id:string;parent_id:string|null};reply?:{id:string;parent_id:string|null};book?:string;ratingBookId?:string}|null=null;
let afterAuth:Page|null=null;
let page:Page|null=null,email='',account:any=null,clubs:any[]=[],home:Home|null=null,ref='',pendingRef='',invite='',report:{kind:string;id:string;label:string;mine?:boolean;sure?:boolean}|null=null;
let inviteInput='';
let usePassword=false;
let codeSent=false,notice='',busy=false,tabHome:'tea'|'home'|'meet'|'votes'|'members'|'manage'='home';
let votes:Record<string,AnonymousVote>={},filters:{kind:string;id:string}[]=[];
let redraw=()=>{},toast=(_s:string)=>{};
const status=()=>'<p class="form-message" role="status" aria-live="polite"></p>';
const submit=(label:string)=>`<button class="primary" type="submit">${label}</button>${status()}`;
const form=(id:string,inside:string)=>`<form id="${id}">${inside}</form>`;
const label=(text:string,name:string,value='',extra='')=>`<label><span class="field-label">${text}</span><input name="${name}" value="${esc(value)}" ${extra}></label>`;
const safeName=(v:any)=>esc(v||'Reader');
const controls=(kind:string,id:string,label:string)=>`<button class="text-button" data-content="${esc(id)}" data-kind="${kind}" data-label="${esc(label)}">Report or block</button>`;
const isHost=()=>home?.role==='host'||home?.role==='cohost';
const bookTitle=(id:string)=>findBook(id)?.t||classicBooks[id]?.title||'Book option';
const pickBooks=bookPicker;
async function persistClubBooks(ids:string[]):Promise<string[]>{
 const saved:string[]=[];
 for(const id of ids){const book=findBook(id);
  if(!book)throw Error('Choose a book again.');
  saved.push(/^(OL\d+W|manual-[0-9a-f-]{36})$/.test(id)?await client.rpc('bookish_register_book',{p_club:home!.club.id,p_book:book}):id);
 }
 return saved;
}
let activeSwitch:ReturnType<typeof bookSwitch>|null=null;
async function checkSwitchHome(club:string,sheet:ReturnType<typeof bookSwitch>,inScope:()=>boolean):Promise<Home|null>{
 while(inScope()){
  try{
   const snapshot:Home=await client.rpc('bookish_club_home',{p_club:club});
   if(snapshot?.club?.id===club&&(snapshot.current_book===null||snapshot.current_book?.id))return snapshot;
  }catch{
   // A missing or incomplete home cannot tell us which write is safe.
  }
  if(!inScope())return null;
  if(!await sheet.ask('We couldn’t confirm the change.',
   'Check your connection. We’ll check the club before trying again.','Check again','Close')){
   toast('Change unconfirmed. Reopen the club to check the current book.');
   return null;
  }
 }
 return null;
}
async function setClubBook(id:string){
 const selected=findBook(id);
 if(!home||!isHost()||!selected)throw Error('Choose a book again.');
 const scope=privateScope(), club=home.club.id, current=home.current_book;
 const normalize=(value:string)=>value.trim().replace(/\s+/g,' ').toLowerCase();
 const same=current&&(current.id===id||current.ol_work_id===id||
  (id.startsWith('manual-')&&normalize(current.title)===normalize(selected.t)&&
   normalize(current.authors?.join(', ')||'')===normalize(selected.a)));
 const sheet=current&&!same?bookSwitch(current.title,selected.t):null;
 activeSwitch=sheet;
 const rememberCurrent=(book:any)=>{
  home!.current_book=book;
  const row=clubs.find(c=>c.id===club);
  if(row)row.current_book=book;
  clearFeatures();
 };
 try{
  if(sheet&&!await sheet.ask())return false;
  if(!scopeMatches(scope))return false;
  const [book]=same?[current.id]:await persistClubBooks([id]);
  if(!book||typeof book!=='string')throw Error('Choose a book again.');
  if(!scopeMatches(scope))return false;
  const changing=sheet&&book!==current.id;
  let finishing=!!changing;
  while(scopeMatches(scope)){
   try{
    if(finishing){
     await client.rpc('bookish_finish_book',{p_club:club,p_book:current.id});
     if(!scopeMatches(scope))return false;
     rememberCurrent(null);
     finishing=false;
    }
    await client.rpc('bookish_set_current_book',{p_club:club,p_book:book});
    break;
   }catch(error){
    if(!changing)throw error;
    const {status,message}=error as Error & {status?:number};
    let reason=message;
    // A lost response can follow a committed write. Never replay it blindly.
    if(!status||status===408||status>=500){
     const snapshot=await checkSwitchHome(club,sheet,()=>scopeMatches(scope));
     if(!client.user){community.recoverAuth();return false;}
     if(!snapshot||!scopeMatches(scope))return false;
     rememberCurrent(snapshot.current_book);
     const actual=snapshot.current_book?.id;
     if(actual===book)break;
     if(actual&&actual!==current.id)throw Error('The club has a different book now. Reopen the club to see it.');
     finishing=!!actual;
     reason=finishing?`${current.title} is still the current book.`:'The club has no current book.';
    }else if(finishing)throw error;
    if(!client.user){
     await sheet.ask('Sign in again to check your club.','Check the current book before trying again.','Sign in again','Close');
     community.recoverAuth();
     return false;
    }
    if(!scopeMatches(scope))return false;
    const retry=finishing
     ?await sheet.ask(`Finish ${current.title} and start ${selected.t}?`,reason,'Try finishing again')
     :await sheet.ask(`${current.title} is finished. We couldn’t start ${selected.t}.`,reason,'Try starting again','Close');
    if(!retry){
     if(!scopeMatches(scope)||finishing)return false;
     try{await openHome(club);}catch{toast('Refresh your club to check the current book.');}
     if(!client.user)community.recoverAuth();
     else if(home?.club.id===club){tabHome='home';redraw();show();}
     return false;
    }
   }
  }
  if(!scopeMatches(scope))return false;
  if(!same)rememberCurrent({id:book,title:selected.t,authors:[selected.a],pages:selected.p,cover_id:selected.c});
 }finally{
  sheet?.close();
  activeSwitch=null;
 }
 try{await openHome(club);}
 catch{
  if(!client.user){community.recoverAuth();return false;}
  featureError='Your book was saved. Reopen the club to refresh everyone’s pages.';
 }
 if(home?.club.id===club&&client.user){page='home';tabHome='home';redraw();show();}
 return true;
}
export const community={
 handles(b:HTMLElement){return !!b.dataset.night||featureHandles(b)||['sign-in','community-close','change-email','use-password','use-email','create-club','redeem-invite','account-settings','delete-account','reload-account','sign-out','rotate-invite','share-invite','back-club-home','delete-mine','moment-continue','moment-share','browse-clubs','new-meeting','edit-profile','blocked-members','back-settings','calendar-prev','calendar-next','club-switcher','meeting-calendar'].includes(b.id)||!!(b.dataset.home||b.dataset.roomTab||b.dataset.decide||b.dataset.ballot||b.dataset.closeVote||b.dataset.winner||b.dataset.content||b.dataset.calendarDate||b.dataset.meetingTime||b.dataset.meetingCalendar);},
 suspendBookmarks(){
  if(!home)return;
  teaRead++;takes=[];replies=[];thread=null;reports=[];teaMore=false;
  if(page==='composer'&&replyParent){
   const draft=document.querySelector<HTMLFormElement>('#room-take');
   if(draft)rememberDraft(draft);
   replyParent=null;page='home';tabHome='tea';
  }
  if(page==='thread'||page==='home'&&tabHome==='tea'){
   page='home';tabHome='tea';teaError='';show();
  }
 },
 async resumeBookmarks(){
  if(!home||!client.user||!page)return;
  const scope=privateScope();
  if(page==='home'&&tabHome==='tea'){
   await Promise.all([loadReading(),loadTea()]);
   if(scopeMatches(scope)&&page==='home'&&tabHome==='tea')show();
  }else if(page==='home'&&tabHome==='manage'&&isHost()){
   await loadReports();if(scopeMatches(scope)&&page==='home'&&tabHome==='manage')show();
  }
 },
 init(render:()=>void,notify:(s:string)=>void){redraw=render;toast=notify;addEventListener('hashchange',()=>{const link=/^#message=bookmark\/([0-9a-f-]{36})$/i.exec(location.hash);if(!link)return;history.replaceState(null,'',location.pathname+location.search);void community.openMessage(`bookish://message/bookmark/${link[1]}`);});const message=/^#message=(take|bookmark|vote|meeting)\/([0-9a-f-]{36})$/i.exec(location.hash);if(message&&uuid.test(message[2])){if(message[1].toLowerCase()==='take'){history.replaceState(null,'',location.pathname+location.search);return;}pendingMessage={kind:message[1].toLowerCase() as CardKind,id:message[2]};history.replaceState(null,'',location.pathname+location.search);afterAuth='message';page='auth';codeSent=false;}const match=/^#invite=([A-Z0-9]{6,12})$/i.exec(location.hash);if(match){inviteInput=match[1].toUpperCase();history.replaceState(null,'',location.pathname+location.search);afterAuth='invite';page='auth';}},
 rendered(){if(page)show();},
 dismiss(){leaveSealed();page=null;pendingRef='';afterAuth=null;authResume=null;drafts={};},
 openInvite(code:string){pendingRef='';authResume=null;drafts={};inviteInput=code;afterAuth='invite';page=client.user?'invite':'auth';codeSent=false;usePassword=false;},
 back(){
  if(activeSwitch){activeSwitch.cancel();return true;}
  if(!page)return false;
  if(page==='log'&&sealed){page='sealed';show();return true;}
  leaveSealed();
  if(home&&page!=='home'){page='home';if(tabHome==='tea'){takes=[];void community.resumeBookmarks().catch(()=>community.recoverAuth());}show();}
  else if(page==='home'&&tabHome!=='home'){tabHome='home';show();}
  else{page=null;pendingRef='';afterAuth=null;authResume=null;drafts={};document.querySelector<HTMLDialogElement>('#detail')?.close();}
  return true;
 },
 recoverAuth(){if(!client.user&&(account||home)){if(isIOS)void MessageCards.clearWidgets().catch(()=>{});privateGeneration++;authResume={page:page||'home',club:home?.club.id||null,tab:tabHome,editing:editingMeeting,thread:threadReference(),reply:replyParent?{id:replyParent.id,parent_id:replyParent.parent_id}:undefined,book:teaBook()?.id,ratingBookId:ratingBook?.id};const target=sealed?.id||(pendingMessage?.kind==='bookmark'?pendingMessage.id:null);if(target){sealed=null;authResume=null;afterAuth='message';pendingMessage={kind:'bookmark',id:target};}clearFeatures();account=null;clubs=[];home=null;votes={};page='auth';codeSent=false;redraw();show();return true;}return false;},
 get signedIn(){return !!client.user;},
 visible(id:string){return !filters.some(f=>f.kind==='club'&&f.id===id);},
 accountView(){return client.user?`<section class="account-profile"><header class="profile-heading"><button id="account-settings" class="profile-settings" aria-label="Account settings">${icon('gear')}</button>${avatar(account?.display_name)}<h1>${safeName(account?.display_name)}</h1><p>${esc(account?.home_city||client.user.email)}</p>${art('b-swoon','profile-art')}</header><h2>My clubs</h2>${clubRows()}<div class="button-row profile-actions"><button id="create-club" class="secondary">Start a club</button><button id="redeem-invite" class="secondary">Use an invite</button></div><button id="reload-account" class="text-button">Refresh my clubs and requests</button></section>`:`<section class="paper account-card guest-account"><div class="guest-account-art">${art('wave','')}</div><h2>A place at the table.</h2><p>Join your people, choose your next book, and make a night of it.</p><button id="sign-in" class="primary">Sign up or sign in</button><button id="redeem-invite" class="secondary">I have an invite code</button><p class="small">One email code. No password to remember. Browsing is always open to guests.</p></section>`;},
 noClubView(){return noClubView();},
 clubView(){return clubs.length?`<section class="my-clubs"><h1>Your reading rooms.</h1><p>Good books, and your people.</p>${clubRows()}<button id="create-club" class="secondary">Start a club</button><button id="redeem-invite" class="text-button">I have an invite code</button></section>`:noClubView();},
 async openMessage(url:string){leaveSealed();try{const widget=/^bookish:\/\/widget\/(read|log|meeting|tea|vote)$/.exec(url);if(widget){widgetIntent=widget[1];pendingMessage=null;if(!client.user){afterAuth='message';page='auth';codeSent=false;}else{await reload();if(clubs.length===1){await openHome(clubs[0].id);if(!client.user){community.recoverAuth();return;}if(!page||home?.club.id!==clubs[0]?.id)return;await followLink();return;}page='message';}show();return;}const match=/^(?:bookish:\/\/message\/|https:\/\/meetbookish\.com\/imessage\/v2\/)(take|bookmark|vote|meeting)\/([0-9a-f-]{36})$/i.exec(url);if(!match||!uuid.test(match[2]))return;if(match[1].toLowerCase()==='take'){toast('This link is unavailable.');return;}widgetIntent=null;pendingMessage={kind:match[1].toLowerCase() as CardKind,id:match[2]};if(!client.user){authResume=null;pendingRef='';afterAuth='message';page='auth';codeSent=false;}else if(pendingMessage.kind==='bookmark'){await openBookmark(match[2]);return;}else{await reload();page='message';}show();}catch{widgetIntent=null;pendingMessage=null;if(!client.user)community.recoverAuth();toast('We could not open that Bookish link. Check your connection, then open it again.');}},
 async join(clubRef:string,context:{name?:string;host?:string}={}){ref=clubRef;joinContext=context;notice='';if(!client.user){pendingRef=clubRef;page='auth';codeSent=false;}else {page='pending';}show();},
 async click(b:HTMLElement):Promise<boolean>{
 if(busy||actionBusy)return true;
 if(b.id==='back-club-home'&&page==='log'&&sealed){page='sealed';show();return true;}
 if(['community-close','back-club-home'].includes(b.id)||b.dataset.home||b.dataset.roomTab)leaveSealed();
 if(b.dataset.night&&home){
  const night=b.dataset.night;
  busy=true;b.setAttribute('aria-busy','true');
  try{if(!await refreshRoom())return true;}
  catch{if(!client.user){community.recoverAuth();return true;}/* Club night explains a lost connection itself. */}
  finally{busy=false;b.removeAttribute('aria-busy');}
  openNight(home!,client,night,()=>{reset();redraw();toast('Signed out. Sign in again to choose a new table PIN.');},()=>{if(client.user)show();else community.recoverAuth();});return true;
 }
 if(featureHandles(b)){await featureClick(b);return true;}
 const id=b.id;
 if(id==='sign-in'){page='auth';codeSent=false;usePassword=false;show();return true;}
 if(id==='community-close'){privateGeneration++;page=null;pendingRef='';afterAuth=null;authResume=null;drafts={};const dialog=document.querySelector<HTMLDialogElement>('#detail');if(dialog){delete dialog.dataset.community;dialog.close();}return true;}
 if(id==='use-password'||id==='use-email'){usePassword=id==='use-password';codeSent=false;show();return true;}
 if(id==='change-email'){codeSent=false;show();return true;}
 if(id==='create-club'||id==='redeem-invite'){if(!client.user){afterAuth=id==='create-club'?'create':'invite';page='auth';codeSent=false;}else page=id==='create-club'?'create':'invite';show();return true;}
 if(id==='edit-profile'||id==='blocked-members'){page=id==='edit-profile'?'profile':'blocked';show();return true;}
 if(id==='back-settings'){page='settings';show();return true;}
 if(id==='browse-clubs'){page=null;notice='';const d=document.querySelector<HTMLDialogElement>('#detail');if(d){delete d.dataset.community;d.close();}document.querySelector<HTMLElement>('[data-tab=near]')?.click();return true;}
 if(id==='club-switcher'){page=null;document.querySelector<HTMLDialogElement>('#detail')?.close();redraw();document.querySelector<HTMLElement>('[data-tab=club]')?.click();return true;}
 if(id==='new-meeting'){editingMeeting=null;calendarMonth=new Date();page='meeting';show();return true;}
 if(id==='calendar-prev'||id==='calendar-next'){const f=document.querySelector<HTMLFormElement>('#room-meeting');if(f)rememberDraft(f);calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+(id==='calendar-next'?1:-1),1);show();return true;}
 if(b.dataset.calendarDate||b.dataset.meetingTime){const f=document.querySelector<HTMLFormElement>('#room-meeting')!;const field=f.elements.namedItem('starts') as HTMLInputElement;const [date,time]=(field.value||localDate(new Date())+'T19:30').split('T');field.value=(b.dataset.calendarDate||date)+'T'+(b.dataset.meetingTime||time);rememberDraft(f);show();return true;}
 if(b.dataset.meetingCalendar){await saveCalendarFile(await client.calendar(b.dataset.meetingCalendar));toast('Calendar file ready. Open it in your calendar.');return true;}
 if(id==='moment-continue'){page='home';tabHome=winnerVote?'home':tabHome;winnerVote=null;show();await followLink();return true;}
 if(id==='moment-share'){if(!invite)invite=await client.rpc('bookish_rotate_invite',{p_club:home!.club.id});await shareClub(home!.club.name,`https://meetbookish.com/app/#invite=${encodeURIComponent(invite)}`);return true;}
 if(id==='account-settings'){featureError='';if(home)try{await loadPreferences();}catch{if(!client.user)throw Error('Your session ended. Sign in again to continue.');featureError='The reminder preference could not load. Try again.';}page='settings';show();return true;}
 if(id==='delete-account'){page='delete';show();return true;}
 if(id==='reload-account'){await reload();const approved=clubs.find(c=>pendingClubs.includes(c.id));if(approved){pendingClubs=pendingClubs.filter(id=>id!==approved.id);persistPending();await openHome(approved.id);presentMoment('approved');}else if(page==='pending'){page=null;notice='';document.querySelector<HTMLDialogElement>('#detail')?.close();}redraw();toast('Your reading room is up to date.');return true;}
 if(id==='sign-out'){const signingOut=client.signOut();reset();redraw();await signingOut;toast('You’re signed out. Your device bookshelf is still here.');return true;}
 if(b.dataset.home){await openHome(b.dataset.home);return true;}
 if(b.dataset.roomTab==='manage'&&!isHost())return true;
 if(b.dataset.roomTab){page='home';if(b.dataset.roomTab==='tea'){await Promise.all([loadTea(),loadReading()]);}tabHome=b.dataset.roomTab as typeof tabHome;if(tabHome==='meet'){try{if(!await refreshRoom())return true;}catch{if(!client.user)throw Error('Your session ended. Sign in again to continue.');}await loadMeetings();}if(tabHome==='votes')await loadRecommendations();if(tabHome==='manage')await loadReports();show();return true;}
 if(id==='rotate-invite'){invite=await client.rpc('bookish_rotate_invite',{p_club:home!.club.id});show();return true;}
 if(id==='share-invite'){await shareClub(home!.club.name,`https://meetbookish.com/app/#invite=${encodeURIComponent(invite)}`);return true;}
 if(b.dataset.decide){await client.rpc('bookish_decide_join',{p_request:b.dataset.decide,p_approve:b.dataset.approve==='true'});await openHome(home!.club.id);tabHome='manage';show();toast('The request has been updated.');return true;}
 if(b.dataset.ballot){await client.rpc('bookish_cast_ballot',{p_vote:b.dataset.vote,p_option:b.dataset.ballot,p_via:'app'});await openHome(home!.club.id);tabHome='votes';show();return true;}
 if(b.dataset.winner){await client.rpc('bookish_close_vote',{p_vote:b.dataset.vote,p_winner:b.dataset.winner});await openHome(home!.club.id);tabHome='votes';show();return true;}
 if(b.dataset.closeVote){await client.rpc('bookish_close_vote',{p_vote:b.dataset.closeVote});await openHome(home!.club.id);tabHome='votes';show();return true;}
 if(b.dataset.content){let target=b.dataset.content;if(client.user&&b.dataset.kind==='club'&&!/^[0-9a-f-]{36}$/i.test(target)){const detail=await client.rpc('bookish_club_detail',{p_ref:target});if(!detail?.club_id)throw Error('This listing is unavailable. Refresh the directory and try again.');target=detail.club_id;}report={kind:b.dataset.kind!,id:target,label:b.dataset.label!,mine:b.dataset.mine==='true'};page='report';if(!client.user){pendingRef='';afterAuth='report';page='auth';codeSent=false;}show();return true;}
 if(id==='delete-mine'&&report?.mine){report.sure=true;show();return true;}
 if(id==='back-club-home'){await loadTea();page='home';tabHome='home';show();return true;}
 return false;
 },
 async submit(f:HTMLFormElement):Promise<boolean>{
 if(!f.id.startsWith('account-')&&!f.id.startsWith('room-'))return false;
 if(busy||!f.reportValidity())return true;
 rememberDraft(f);busy=true;const values=new FormData(f),get=(n:string)=>String(values.get(n)||'').trim();
 const button=f.querySelector<HTMLButtonElement>('button[type=submit]')!,out=f.querySelector<HTMLElement>('.form-message')!;button.disabled=true;out.textContent='';
 try{
  if(await featureSubmit(f,values,get)){delete drafts[draftKey(f.id)];return true;}
  if(f.id==='account-email'){email=get('email').toLowerCase();await client.start(email);codeSent=true;show();}
  if(f.id==='account-code'||f.id==='account-password'){if(f.id==='account-code')await client.verify(email,get('token'));else{email=get('email').toLowerCase();await client.password(email,String(values.get('password')||''));}await reload();if(account?.adult_confirmed&&account?.terms_version==='2026-10-15')await continueAfterAuth();else{page='terms';redraw();show();}}
  if(f.id==='account-terms'){await client.rpc('bookish_accept_terms',{p_version:'2026-10-15',p_adult:true});await client.update('bookish_profiles',`id=eq.${client.user!.id}`,{display_name:get('display_name'),home_city:get('home_city')||null});await reload();await continueAfterAuth();}
  if(f.id==='account-profile'){await client.update('bookish_profiles',`id=eq.${client.user!.id}`,{display_name:get('display_name'),home_city:get('home_city')||null});await reload();page='settings';redraw();show();toast('Your account is updated.');}
  if(f.id==='account-create'){const club=await client.rpc('bookish_create_club',{p_name:get('name'),p_city:get('city'),p_state:get('state').toUpperCase()});let published=true;try{await client.rpc('bookish_set_visibility',{p_club:club,p_visibility:get('visibility')});}catch{published=false;}await reload();await openHome(club);presentMoment('started');if(!published)toast('Your club is created and stays unlisted. Correct its city at the host desk, or choose Hidden to invite readers anywhere.');}
  if(f.id==='account-invite'){const club=await client.rpc('bookish_redeem_invite',{p_code:get('code').toUpperCase()});inviteInput='';await reload();await openHome(club);presentMoment('approved');if(pendingMessage?.kind==='bookmark')await followLink();}
  if(f.id==='account-join'){const result=await client.edge('bookish-account-join',{p_ref:ref,p_note:get('note')});if(result.status==='joined'){await reload();await openHome(result.club_id);presentMoment('approved');}else{if(result.club_id&&!pendingClubs.includes(result.club_id)){pendingClubs.push(result.club_id);persistPending();}notice='Your request is with the host. Come back to this club to check whether you’re in.';show();}}
  if(f.id==='account-delete'){if(get('confirm')!=='DELETE')throw Error('Type DELETE to confirm.');await client.edge('bookish-delete-account');reset();redraw();toast('Your Bookish account and personal content have been deleted.');}
  if(f.id==='account-report'&&report?.kind==='rating'){await actOnRating((name,args)=>client.rpc(name,args),report.id,get('action') as 'report'|'hide'|'block',get('action')==='report'?requiredReason(get('reason')):null);await loadLibrary();page='shelf';show();return true;}
  if(f.id==='account-report'){if(report!.kind==='club'&&!/^[0-9a-f-]{36}$/i.test(report!.id)){const detail=await client.rpc('bookish_club_detail',{p_ref:report!.id});if(!detail?.club_id)throw Error('This listing is unavailable. Refresh the directory and try again.');report!.id=detail.club_id;}const reason=get('action')==='report'?requiredReason(get('reason')):null;if(report!.kind==='take'){await client.rpc('bookish_bookmark_action',{p_take:report!.id,p_action:get('action'),p_reason:reason});const target=home?.club.id;report=null;await reload();if(target&&clubs.some(c=>c.id===target)){await openHome(target);tabHome='tea';show();}else{page=null;home=null;redraw();}toast(get('action')==='delete'?'Deleted.':'Thank you. This is hidden from your reading room.');return true;}await client.rpc('bookish_content_action',{p_kind:report!.kind,p_id:report!.id,p_action:get('action'),p_reason:reason});await reload();const was=report!.kind;page=null;home=null;redraw();toast(was==='member'?'This reader is hidden from your reading room.':'Thank you. This content is hidden from your reading room.');}
  if(f.id==='room-privacy'){await client.rpc('bookish_set_visibility',{p_club:home!.club.id,p_visibility:get('visibility')});home!.club.visibility=get('visibility');show();toast('Club privacy saved.');}
  if(f.id==='room-rating'){if(libraryError)throw Error('Refresh your shelf before saving your rating.');await saveBookRating((name,args)=>client.rpc(name,args),home!.club.id,ratingBook.id,{hearts:Number(get('hearts')),take:get('take')});delete drafts[draftKey(f.id)];await loadLibrary();page='shelf';show();toast('Your rating is saved.');}
  if(f.id==='room-book'&&!await setClubBook(get('book')))return true;
  if(f.id==='room-meeting'){await client.rpc(editingMeeting?'bookish_edit_meeting':'bookish_schedule_meeting',{...(editingMeeting?{p_meeting:editingMeeting.id,p_cancel:false}:{p_club:home!.club.id}),p_starts:new Date(get('starts')).toISOString(),p_title:get('title'),p_location:get('location'),p_stop:get('stop')===''?null:Number(get('stop'))});await openHome(home!.club.id);tabHome='meet';await loadMeetings();show();}
  if(f.id==='room-vote'){const books=values.getAll('books').map(String);if(books.length<2||books.length>4)throw Error('Choose two to four books for the table.');await client.rpc('bookish_open_vote',{p_club:home!.club.id,p_closes:new Date(get('closes')).toISOString(),p_books:await persistClubBooks(books),p_chat:false});await openHome(home!.club.id);tabHome='votes';show();}
  if(f.id==='room-city'){await client.rpc('bookish_set_club_city',{p_club:home!.club.id,p_city:get('city'),p_state:get('state').toUpperCase()});await openHome(home!.club.id);tabHome='manage';show();}
  if(f.id==='room-visibility'){await client.rpc('bookish_set_visibility',{p_club:home!.club.id,p_visibility:get('visibility')});await openHome(home!.club.id);tabHome='manage';show();}
 delete drafts[draftKey(f.id)];
 }catch(e){out.textContent=(e as Error).message;if(!client.user)community.recoverAuth();}finally{busy=false;button.disabled=false;if(f.id==='room-book'&&button.isConnected)button.focus();}
 return true;
 }
};
// Your own words can't be reported, blocked, or hidden. They can go, and friends' replies go with them.
function renderMine(kind:string,sure:boolean){
 const keep=`<button type="button" data-room-tab="tea" class="secondary keep-mine">Keep it</button>`;
 const words=[thread,...takes,...replies].find(t=>t?.id===report?.id)?.body,quote=words?`<p class="report-target">${esc(words)}</p>`:'';
 if(!sure)return hero('b-shh','Your name is on it',`Your ${kind}`)+quote+`<button id="delete-mine" class="primary">Delete my ${kind}</button>${keep}`;
 return hero('b-shh','One last look',`Delete your ${kind}?`)+quote+`<p class="delete-warning">It disappears for everyone, along with any replies friends left under it. You can’t undo this.</p>`+
  form('account-report',`<input type="hidden" name="action" value="delete">`+submit(`Yes, delete my ${kind}`))+keep;
}
function clubRows(){return clubs.length?`<ul class="profile-clubs">${clubs.map(c=>`<li><button class="club-link" data-home="${esc(c.id)}">${c.current_book?bookCover(c.current_book.id,c.current_book.title):spot('books',30)}<span><strong>${esc(c.name)}</strong><small>${esc(c.city)}, ${esc(c.state)} · ${c.role==='host'?'Host':'Member'}${c.current_book?.title?` · Reading ${esc(c.current_book.title)}`:''}</small></span>${icon('chev')}</button></li>`).join('')}</ul>`:'<p class="small">Your chair is waiting. Join a club or gather your own readers.</p>';}
function noClubView(){return `<section class="no-club-state"><div class="empty-club-art">${art('wave','')}</div><h1>You’re not in a club yet.</h1><p>Find one near you, join with a code from a friend, or start your own.</p><button data-tab="near" class="primary">Find a club near me</button><button id="redeem-invite" class="text-button">I have an invite code</button><button id="create-club" class="text-button">Start a club</button></section>`;}
function presentMoment(kind:'approved'|'started'){if(home&&!hasSeen(kind,home.club.id)){markSeen(kind,home.club.id);page=kind;show();}}
let requests:any[]=[];
async function reload(){if(!client.user)return;const generation=privateGeneration,userID=client.user.id;const result=await Promise.all([client.rpc('bookish_my_account'),client.rpc('bookish_my_clubs'),client.rpc('bookish_my_content_filters')]);if(generation!==privateGeneration||userID!==client.user?.id)return;account=result[0];clubs=result[1]||[];filters=result[2]||[];pendingClubs=readPending();
 // Somebody removed from the open club must not find it again behind Back.
 if(home&&!clubs.some(c=>c.id===home!.club.id)){home=null;clearFeatures();}}
function reset(){privateGeneration++;leaveSealed();if(isIOS)void MessageCards.clearWidgets().catch(()=>{});clearFeatures();readingRequest.clear();account=null;clubs=[];home=null;votes={};filters=[];pendingClubs=[];page=null;afterAuth=null;pendingRef='';notice='';invite='';usePassword=false;authResume=null;drafts={};}
// A host may have set or moved the date, or picked a new book, since this screen loaded.
async function refreshRoom():Promise<boolean>{
 const scope=privateScope();
 const fresh:Home=await client.rpc('bookish_club_home',{p_club:scope.club});
 if(!scopeMatches(scope)||!home)return false;
 if(fresh?.club)home={...home,current_book:fresh.current_book,members:fresh.members,meetings:fresh.meetings};
 return true;
}
async function openHome(id:string){
 const generation=++privateGeneration,owner=client.user?.id;
 const loaded:Home=await client.rpc('bookish_club_home',{p_club:id});
 if(generation!==privateGeneration||owner!==client.user?.id)return;
 if(!loaded?.club)throw Error('This club is unavailable. Refresh your clubs and try again.');
 const queue=loaded.role==='host'||loaded.role==='cohost'?await client.rpc('bookish_join_queue',{p_club:id}):[];
 const loadedBooks=loaded.current_book?[serverBook(loaded.current_book)]:[];
 const bookIds=[...new Set((loaded.votes||[]).flatMap(v=>v.options?.map((o:any)=>o.book_id)||[]))] as string[];
 if(bookIds.length){const query=new URLSearchParams({select:'id,title,authors,pages,first_year,ol_work_id,cover_id,moods,series_key,series_pos',id:`in.(${bookIds.map(id=>JSON.stringify(id)).join(',')})`});const rows=await client.read('bookish_books',query.toString());for(const book of rows)loadedBooks.push(serverBook(book));}
 const tallies:Record<string,AnonymousVote>={};for(const vote of loaded.votes||[])tallies[vote.id]=await loadAnonymousVote((name,args)=>client.rpc(name,args),vote.id);
 if(generation!==privateGeneration||owner!==client.user?.id)return;
 for(const book of loadedBooks)void rememberBook(book,false);
 home=loaded;clearFeatures();page='home';tabHome='tea';invite='';notice='';requests=queue;votes=tallies;
 const approved=pendingClubs.includes(id);if(approved){pendingClubs=pendingClubs.filter(cid=>cid!==id);persistPending();}
 const closed=(home.votes||[]).find(v=>v.status==='closed'&&!hasSeen('winner',v.id));if(closed){winnerVote=closed;page='winner';}if(approved)presentMoment('approved');
 await Promise.all([loadReading(),loadTea(),loadNotifications().catch(e=>{if(!client.user)throw e;})]);
 if(generation===privateGeneration&&owner===client.user?.id){show();if(page==='winner'&&closed)markSeen('winner',closed.id);}
}
function show(){
 if(!page)return;
 // Coming back to the app redraws the club. It must never open on top of the table phone.
 if(document.getElementById('club-night'))return;
 syncWidgets();
 let d=document.querySelector<HTMLDialogElement>('#detail');if(!d)return;
 d.className='community-dialog';delete d.dataset.bookDetail;
 d.dataset.community=page==='auth'&&codeSent?'auth-code':page;
 const titles:Partial<Record<Page,string>>={settings:'Settings',create:'Start a club',invite:'Join with an invite',report:report?.mine?'My bookmarks':'Safety',delete:'Your account',meeting:editingMeeting?'Edit meeting':'New meeting',profile:'Name and city',blocked:'Blocked members',notifications:'Notifications',thread:'Bookmarks',card:card?.kind==='bookmark'?'Send it sealed':'Send to the group chat',sealed:'Sealed bookmark',message:'Open your reading room',menu:'Menu',privacy:'Club privacy',rating:'Rate the book',shelf:'Our shelf',recommendations:'Up next for you',widgets:'Widgets',home:tabHome==='members'?'Members':tabHome==='manage'?'Host desk':''};
 const roomHeader=(page==='home'&&home&&tabHome!=='members')||page==='log'||page==='composer';
 const top=roomHeader?`<div class="community-top room-top"><button id="club-switcher" class="room-top-switcher"><span class="room-cup">${spot('tea',23)}</span><span id="detail-title">${esc(home!.club.name)}</span>${icon('chevd')}</button><button id="open-notifications" class="notification-bell" aria-label="Notifications">${icon('bell')}</button><button id="open-menu" class="community-back" aria-label="Open menu">${icon('list')}</button><details class="room-section-menu"><summary class="sr-only">Club tools</summary><div><button data-room-tab="members">Members</button>${isHost()?'<button data-room-tab="manage">Host desk</button>':''}<button id="account-settings">Settings</button><button id="club-switcher">Switch clubs</button></div></details></div>`:`<div class="community-top"><button id="${['profile','blocked'].includes(page)?'back-settings':home&&['privacy','rating','shelf','recommendations','widgets','menu','meeting','notifications','thread','card','message','sealed'].includes(page)||page==='home'&&tabHome==='members'?'back-club-home':'community-close'}" class="community-back" aria-label="Back">${icon('back')}</button><h1 id="detail-title" class="community-nav-title" tabindex="-1">${titles[page]||''}</h1>${page==='notifications'?'<button id="mark-all-read" class="text-button">Mark all read</button>':page==='meeting'?'<button type="submit" form="room-meeting" class="text-button">Save</button>':page==='home'&&tabHome==='members'?'<button id="open-menu" class="community-back" aria-label="Invite and club menu">'+icon('plus')+'</button>':'<span class="community-top-spacer"></span>'}</div>`;
 const bookmarks=page==='home'&&tabHome==='tea'&&home?.current_book;
 const bookmarkTop=`<div class="bookmark-top"><button data-room-tab="home" aria-label="Back to book">${icon('back')}</button><img alt="Bookish" src="${appAsset('img/wordmark-320.webp')}"><button id="open-menu" aria-label="Open menu">···</button></div>`;
 d.innerHTML=(bookmarks?bookmarkTop:page==='composer'||page==='log'?'':top)+`<div class="community-content">${featureError?`<p class="feature-error" role="status">${esc(featureError)}</p>`:''}${body()}</div>${page==='home'?roomNavigation():''}`;
 restoreDrafts(d);bindFeatureForms(d);bindBookPickers(d);
 const list=d.querySelector<HTMLInputElement>('#list-club'),visibilitySelect=d.querySelector<HTMLSelectElement>('select[name=visibility]');if(list&&visibilitySelect){let listedValue=visibilitySelect.value==='open'?'open':'private';list.checked=visibilitySelect.value!=='hidden';list.onchange=()=>{if(list.checked)visibilitySelect.value=listedValue;else{if(visibilitySelect.value!=='hidden')listedValue=visibilitySelect.value;visibilitySelect.value='hidden';}};visibilitySelect.onchange=()=>{list.checked=visibilitySelect.value!=='hidden';if(list.checked)listedValue=visibilitySelect.value;};}
 const starts=d.querySelector<HTMLInputElement>('#meeting-starts');if(starts){const sync=()=>{for(const b of d.querySelectorAll<HTMLElement>('[data-calendar-date]'))b.setAttribute('aria-pressed',String(b.dataset.calendarDate===starts.value.split('T')[0]));for(const b of d.querySelectorAll<HTMLElement>('[data-meeting-time]'))b.setAttribute('aria-pressed',String(b.dataset.meetingTime===starts.value.split('T')[1]));};starts.oninput=sync;sync();}
 for(const image of d.querySelectorAll<HTMLImageElement>('.community-book-cover img')){image.addEventListener('error',()=>image.remove());image.addEventListener('load',()=>{if(image.naturalWidth<10)image.remove();});}
 const code=d.querySelector<HTMLInputElement>('#email-code');
 if(code){code.enterKeyHint='done';code.autocapitalize='off';code.spellcheck=false;const update=()=>{code.value=code.value.replace(/[^0-9]/g,'').slice(0,4);const length=4;const field=code.closest<HTMLElement>('.code-field')!;field.dataset.codeLength=String(length);field.style.setProperty('--code-length',String(length));field.querySelector('.code-boxes')!.innerHTML=Array.from({length},(_,i)=>`<span>${code.value[i]||''}</span>`).join('');};code.addEventListener('input',update);update();}
 if(!d.open)d.showModal();d.oncancel=()=>{leaveSealed();page=null;authResume=null;afterAuth=null;pendingRef='';delete d.dataset.community;};d.scrollTop=0;d.querySelector<HTMLElement>('h1')?.focus({preventScroll:true});

}
const draftKey=(id:string)=>id.startsWith('room-')?`${id}:${client.user?.id||'guest'}:${home?.club.id||authResume?.club||'none'}${['room-take','room-reading','room-rating'].includes(id)?':'+((id==='room-take'?teaBook()?.id:(id==='room-rating'?ratingBook?.id:home?.current_book?.id))||'none')+(id==='room-take'?':'+(replyParent?.id||'root'):''):''}`:id;
function rememberDraft(f:HTMLFormElement){
 if(['account-email','account-code','account-password','account-delete'].includes(f.id))return;
 const draft:Draft={};for(const el of f.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')){if(!el.name||el instanceof HTMLInputElement&&el.type==='radio'&&!el.checked)continue;draft[el.name]=el instanceof HTMLInputElement&&el.type==='checkbox'?el.checked:el instanceof HTMLSelectElement&&el.multiple?[...el.selectedOptions].map(o=>o.value):el.value;}drafts[draftKey(f.id)]=draft;
}
function restoreDrafts(d:HTMLElement){for(const f of d.querySelectorAll<HTMLFormElement>('form')){const draft=drafts[draftKey(f.id)];if(!draft)continue;for(const el of f.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('input,select,textarea')){const value=draft[el.name];if(value===undefined)continue;if(el instanceof HTMLInputElement&&el.type==='radio')el.checked=el.value===value;else if(el instanceof HTMLInputElement&&el.type==='checkbox')el.checked=value===true;else if(el instanceof HTMLSelectElement&&el.multiple&&Array.isArray(value)){for(const option of el.options)option.selected=value.includes(option.value);}else if(typeof value==='string')el.value=value;}}}
async function continueAfterAuth(){
 if(!authResume&&!pendingRef&&afterAuth==='message'&&pendingMessage?.kind==='bookmark'){afterAuth=null;const id=pendingMessage.id;sealed={id,state:'opening'};page='sealed';redraw();await openBookmark(id);return;}
 if(authResume){const resume=authResume;authResume=null;if(resume.club)await openHome(resume.club);page=resume.page==='card'?'home':resume.page;tabHome=resume.tab;if(resume.page==='rating'){await loadLibrary();ratingBook=library?.books.find((e:any)=>e.book.id===resume.ratingBookId)?.book||null;if(!ratingBook){page='shelf';featureError='That book is unavailable in this club. Your draft is kept for its original book.';}}editingMeeting=resume.editing?home?.meetings.find(m=>m.id===resume.editing.id)||null:null;if(resume.book&&resume.book!==home?.current_book?.id&&['composer','thread','log'].includes(resume.page)){page='home';featureError='The club has changed books. Your previous draft was kept for that book.';}else{if(resume.thread){thread=await fetchTake(resume.thread);if(!thread)throw Error('This conversation is unavailable. Reopen Bookmarks.');await loadReplies();}if(resume.reply){replyParent=thread?.id===resume.reply.id?thread:await fetchTake(resume.reply);if(!replyParent||replyParent.sealed||replyParent.body===null){page='thread';replyParent=null;featureError='This reply stays sealed at your current bookmark.';}}}}
 else{page=pendingRef?'pending':afterAuth;if(pendingRef){ref=pendingRef;pendingRef='';}}
 afterAuth=null;const approved=clubs.find(c=>pendingClubs.includes(c.id));if(approved&&!page)await openHome(approved.id);redraw();if(page)show();else{document.querySelector<HTMLElement>('.tabs [data-tab=club]')?.click();toast('Welcome to your reading room.');}
}
const heading=(kicker:string,title:string)=>`<p class="eyebrow">${kicker}</p><h1 id="detail-title" tabindex="-1">${title}</h1>`;
const visibility=(value='private')=>`<label><span class="field-label">Who can find and join</span><select name="visibility"><option value="open" ${value==='open'?'selected':''}>Open: anyone can find and join</option><option value="private" ${value==='private'?'selected':''}>Private: visible, host approves</option><option value="hidden" ${value==='hidden'?'selected':''}>Hidden: invitation only</option></select></label>`;
const hero=(name:string,kicker:string,title:string,description='')=>`<header class="community-hero">${art(name,'community-hero-art')}<div>${heading(kicker,title)}${description?`<p>${description}</p>`:''}</div></header>`;
const avatar=(name:string,index=0)=>`<span class="reader-avatar reader-color-${index%6}" aria-hidden="true">${esc((name||'R').trim().slice(0,1).toUpperCase())}</span>`;
const codeField=()=>`<label for="email-code" class="field-label">Email code</label><div class="code-field" data-code-length="4" style="--code-length:4"><input id="email-code" aria-describedby="code-help" name="token" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{4}" minlength="4"><span class="code-boxes" aria-hidden="true"></span></div><p id="code-help" class="small">Enter the code from your email.</p>`;
function body():string{
 const feature=featureBody();if(feature!==null)return feature;
 const toBookmark=afterAuth==='message'&&pendingMessage?.kind==='bookmark';
 if(page==='auth')return hero(codeSent||toBookmark?'b-envelope':'b-laugh','A chair with your name on it',codeSent?'Check your inbox.':toBookmark?'Sign in to open your bookmark.':usePassword?'Welcome back.':afterAuth==='create'?'Start your club.':afterAuth==='invite'?'Join your club.':'Save your seat.',codeSent?`We sent a sign-in code to <strong>${esc(email)}</strong>. It works for new and returning readers.`:usePassword?'Use the password for your existing Bookish account. New readers can use an email code instead.':afterAuth==='create'?'First, confirm your email. Then give your club a name and invite your readers.':afterAuth==='invite'?'Confirm your email first. Then use your invitation to join the club.':'We’ll email you a code to sign up or sign in.')+`<div class="auth-form">${usePassword?form('account-password',label('Email address','email',email,'required type="email" autocomplete="username" maxlength="254"')+label('Password','password','','required type="password" autocomplete="current-password" maxlength="256"')+submit('Sign in'))+'<button id="use-email" class="text-button">Use an email code instead</button>':codeSent?form('account-code',codeField()+submit('Open my reading room'))+'<button id="change-email" class="text-button">Use another email or request a new code</button>':form('account-email',label('Email address','email',email,'required type="email" autocomplete="email" maxlength="254"')+submit('Email me a code'))+'<button id="use-password" class="text-button">Sign in with a password</button>'}</div><p class="small session-note">Your session stays in memory for this visit. Close Bookish to clear it. <a href="https://meetbookish.com/privacy/" target="_blank" rel="noopener">Privacy</a></p>`;
 if(page==='terms')return hero('b-shh','Before we settle in','The house rules.','Four, and they’re short.')+`<div class="house-rules"><div>${spot('tea',36)}<div><h2>Spill about the book, never the club.</h2><p>Takes are about pages and people in the story, not the people in your living room.</p></div></div><div>${spot('blindfold',36)}<div><h2>Spoilers stay sealed.</h2><p>Every take has a page. Anything past yours stays closed until you get there.</p></div></div><div>${spot('masks',36)}<div><h2>Bookmarks carry your name.</h2><p>Keep harassment out. Report or block anyone who makes the room unkind.</p></div></div><div>${spot('house',36)}<div><h2>Your address stays home.</h2><p>Clubs show up by city only. The exact spot is for members.</p></div></div></div>`+form('account-terms',`<details class="terms-details"><summary>Your details and agreement, required</summary>`+label('Your display name','display_name',account?.display_name==='Reader'?'':account?.display_name,'required minlength="2" maxlength="50" autocomplete="nickname"')+label('Home city, optional','home_city',account?.home_city||'','maxlength="80"')+`<label class="check"><input type="checkbox" name="adult" required><span>I am 18 or older.</span></label><label class="check"><input type="checkbox" name="terms" required><span>I agree to the <a href="https://meetbookish.com/terms/" target="_blank" rel="noopener">Terms and house rules</a>, and I have read the <a href="https://meetbookish.com/privacy/" target="_blank" rel="noopener">Privacy Policy</a>.</span></label></details>`+submit('I’m in'));
 if(page==='settings')return `${art('tea','settings-decoration')}${home?renderPreferences():''}<div class="settings-groups"><p class="community-label">Account</p><div class="settings-group"><button id="edit-profile" class="settings-row"><span>Name and city</span><small>${safeName(account?.display_name)}${account?.home_city?', '+esc(account.home_city):''}</small>${icon('chev')}</button><button id="blocked-members" class="settings-row"><span>Blocked members</span><small>${filters.filter(f=>f.kind==='member').length}</small>${icon('chev')}</button><div class="settings-row"><a href="https://meetbookish.com/terms/" target="_blank" rel="noopener">House rules and terms</a><a class="settings-privacy" href="https://meetbookish.com/privacy/" target="_blank" rel="noopener">Privacy</a>${icon('chev')}</div><a class="settings-row" href="mailto:hello@meetbookish.com"><span>Help</span><small>hello@meetbookish.com</small>${icon('chev')}</a><button id="delete-account" class="settings-row danger"><span>Delete my account</span>${icon('chev')}</button></div><div class="settings-session"><button id="sign-out" class="text-button">Sign out</button><p class="small settings-note">Your memberships, ratings, and votes sync with Bookish. Saved books and device reminders stay on this device.</p></div></div>`;
 if(page==='profile')return heading('Your account','Name and city.')+form('account-profile',label('Display name','display_name',account?.display_name,'required minlength="2" maxlength="50"')+label('Home city, optional','home_city',account?.home_city||'','maxlength="80"')+submit('Save my details'));
 if(page==='blocked')return heading('Your reading room','Blocked members.')+`<div class="community-card"><p>${filters.filter(f=>f.kind==='member').length?`${filters.filter(f=>f.kind==='member').length} ${filters.filter(f=>f.kind==='member').length===1?'reader is':'readers are'} hidden from your room.`:'You haven’t blocked any readers.'}</p><p class="small">Use Report or block on a member’s profile to keep your reading room comfortable. For help with a block, <a href="mailto:hello@meetbookish.com">contact Bookish</a>.</p></div>`;
 if(page==='meeting')return renderMeetingForm();
 if(page==='approved'||page==='started'||page==='winner')return renderMoment();
 if(page==='delete')return hero('b-wave','A last page','Delete your account?')+`<div class="community-card"><p>This permanently deletes your Bookish account, profile, memberships, votes, and personal posts. If you host a club, another member becomes host, or a club with no other members is deleted.</p><p>This cannot be undone. Your device bookshelf remains on this device.</p></div>`+form('account-delete',label('Type DELETE to confirm','confirm','','required pattern="DELETE" autocomplete="off"')+submit('Permanently delete my account'));
 if(page==='create')return `<header class="bring-heading"><h1>Bring your club.</h1><p>Keep your group text. Give your club a home, then invite your people.</p></header>${form('account-create',`<div class="bring-create-paper">${label('Club name','name','','required minlength="2" maxlength="140"')}<div class="city-fields">${label('City','city','','required maxlength="80"')}${label('State','state','','required pattern="[A-Za-z]{2}" maxlength="2"')}</div><details class="create-privacy-details"><summary>Who can find and join</summary><div class="listing-choice"><label class="listing-toggle"><span>List my club in discovery<small>City only, never an address.</small></span><input id="list-club" type="checkbox" checked></label>${visibility()}</div></details><p class="small">Only members ever see an address.</p></div><div class="bring-share-paper"><img class="bring-chat-art" src="${appAsset('v3/bring-chat.png')}" alt=""><div><h2>Drop it in the group text</h2><p>Create your club, then send its invitation to your people.</p></div>${submit('Create club and invite')}</div>`)}${art('envelope','bring-create-art')}<p class="create-private-note">Your club starts Private. Change it anytime.</p>`;
 if(page==='invite')return hero('b-envelope','A seat saved for you','Your invitation awaits.')+`<p>Enter the code from your host. Invitations let you into Open, Private, and Hidden clubs.</p>`+form('account-invite',label('Invite code','code',inviteInput,'required maxlength="12" autocapitalize="characters"')+submit('Join with invite'));
 if(page==='pending')return notice?`<div class="request-sent">${art('cheer','sent-art')}${heading('Your next chapter','Fingers crossed.')}<p>${esc(notice)}</p><div class="community-card request-steps"><div><span class="step-dot done">${icon('check')}</span><div><strong>Request sent</strong><p>With your host for review</p></div></div><div><span class="step-dot"></span><div><strong>Your host approves</strong><p>Check back to see whether you’re in.</p></div></div><div><span class="step-dot"></span><div><strong>A chair at the table</strong><p>Club books, votes, and meeting details unlock.</p></div></div></div><button class="primary" id="reload-account">Check my request</button><button class="secondary" id="browse-clubs">Keep browsing clubs</button></div>`:`<div class="join-club-backdrop"><span>${esc(joinContext.name||'Your next reading room')}</span></div><div class="join-request-sheet">${hero('b-envelope','Request to join',joinContext.host?`Say hi to ${esc(joinContext.host)}.`:'Say hi to your host.','A line about you helps. Hosts read every one.')}${form('account-join',`<label><span class="field-label">A note for the host, optional</span><textarea name="note" maxlength="500" rows="4" placeholder="Tell them what you love to read."></textarea></label><p class="community-label">What ${joinContext.host?esc(joinContext.host):'your host'} will see</p><div class="community-card joining-profile">${avatar(account?.display_name)}<div><strong>${safeName(account?.display_name)}</strong>${account?.home_city?`<p>${esc(account.home_city)}</p>`:''}</div></div><p class="small">Your name, city, and note. Never your email. Open clubs welcome you straight in, and private clubs ask the host.</p>`+submit('Join or request a chair'))}</div>`;
 if(page==='report'&&report?.mine)return renderMine(report.label.toLowerCase(),!!report.sure);
 if(page==='report')return hero('b-shh','Keep our reading room kind','Report or block')+`<p class="report-target">${esc(report?.label)}</p>`+form('account-report',`<label><span class="field-label">What would you like to do?</span><select name="action"><option value="report">Report and hide this content</option><option value="block">Block this content or reader</option><option value="hide">Hide this content</option></select></label><label><span class="field-label">Tell us what happened</span><textarea name="reason" maxlength="500" rows="4" placeholder="Share what our safety team should know."></textarea></label><p class="small">Reports go to the Bookish safety team for review. Blocking a reader hides their profile and future discussions from your room.</p>`+submit('Send and hide'));
 if(page==='home'&&home)return renderHome();
 return '';
}
const titleCase=(value:string)=>value==='cohost'?'Co-host':value.charAt(0).toUpperCase()+value.slice(1);
function renderHome(){
 const c=home!.club,meeting=upcomingMeetings()[0],empty=tabHome==='home'&&!home!.current_book&&!meeting;
 return (tabHome==='members'?'':`${empty?'':`<div class="room-tabs ${tabHome==='tea'?'tea-sections':''}" role="group" aria-label="Club sections">${(['tea','home','meet','votes']).map(t=>`<button data-room-tab="${t}" aria-pressed="${tabHome===t}">${t==='manage'?'Host desk':t==='tea'?'Bookmarks':t==='home'?'Book':t==='votes'?'Vote':t[0].toUpperCase()+t.slice(1)}</button>`).join('')}</div>`}`)+(

 tabHome==='members'?`<section class="room-members">${isHost()?renderRequests():''}<h2>${home!.members.length} ${home!.members.length===1?'member':'members'}</h2><ul class="member-list community-card">${home!.members.map((m,i)=>`<li>${avatar(m.display_name,i)}<div class="member-info"><strong>${safeName(m.display_name)}${m.user_id===client.user!.id?' (you)':''}</strong><p class="small">${esc(m.role==='member'?'Joined in '+new Date(m.joined_at).toLocaleDateString([],{month:'long',timeZone:'UTC'}):titleCase(m.role))}</p></div>${m.user_id!==client.user!.id?controls('member',m.user_id,m.display_name):'<span class="member-you">You</span>'}</li>`).join('')}</ul>${art('wave','members-art')}</section>`:
 tabHome==='tea'&&home!.current_book?teaView(home!.current_book,takes,teaError||readingError,teaMore,reading,signature(),lastLeft):tabHome==='votes'?renderVotes():tabHome==='manage'&&isHost()?renderManage():tabHome==='meet'?nightLinks(home!)+renderMeetings():home!.current_book?readingView(home!.current_book,reading,readingError,client.user!.id)+`<div class="book-library-links"><button id="rate-book">Rate the book</button><button id="our-shelf">Our shelf</button></div>`+`<section class="community-card room-safety"><h2>Keep the table kind</h2><p>Respect each reader, and keep meeting details private.</p>${controls('club',c.id,c.name)}</section>`:`<section class="empty-club-home"><div class="empty-club-art">${art('tea','')}</div><h2>A fresh chapter awaits.</h2><p>${isHost()?'Your people have a place. Choose your first book, start a vote, or set a date to gather.':'Your reading room is ready. The host will share your first book and club night here.'}</p>${isHost()?'<button class="primary" data-room-tab="manage">Choose our first book</button>':'<button class="primary" data-room-tab="members">Meet the readers</button>'}</section>`);
}
function upcomingMeetings(){return (home?.meetings||[]).filter(m=>m.status!=='cancelled'&&new Date(m.starts_at).getTime()>=Date.now()).sort((a,b)=>new Date(a.starts_at).getTime()-new Date(b.starts_at).getTime());}
function meetingRoomArt(day:number){
 return `<div class="meeting-room-art" aria-hidden="true"><img src="${appAsset('img/club-evening.webp')}" alt=""><span class="calendar-spot">${day}</span></div>`;
}
function renderMeetings(){return `<section class="room-meetings"><div class="section-title"><h2>Our next gathering</h2>${isHost()&&upcomingMeetings().length?'<button id="new-meeting" class="text-button">New meeting</button>':''}</div>${upcomingMeetings().map((m,index)=>{const date=new Date(m.starts_at),detail=meetingDetails[m.id];return `<article class="meeting-event"><div class="meeting-card community-card">${meetingRoomArt(date.getDate())}<div class="meeting-date" aria-hidden="true"><span>${esc(date.toLocaleDateString([],{month:'short'}))}</span><strong>${date.getDate()}</strong><small>${esc(date.toLocaleDateString([],{weekday:'short'}))}</small></div><div class="meeting-details"><p class="eyebrow">Club night</p><h3>${esc(m.title)}</h3><p>${icon('cal')}${esc(date.toLocaleString([], {dateStyle:'medium',timeStyle:'short'}))}</p><p>${icon('pin')}${esc(m.location||'Your host will share the place here.')}</p><p class="small">Address shown to members only</p></div>${detail?`<div class="meeting-interactions"><div class="rsvp-choices" role="group" aria-label="Your RSVP">${(['yes','maybe','cant'] as const).map(response=>`<button data-rsvp="${response}" data-meeting="${esc(m.id)}" aria-pressed="${detail.my_rsvp===response}">${response==='yes'?'Going':response==='maybe'?'Maybe':'Can’t'}</button>`).join('')}</div><p class="rsvp-counts">${detail.counts.yes} going, ${detail.counts.maybe} maybe</p></div>`:`<div class="meeting-interactions"><p class="small">${esc(meetingErrors[m.id]||'Open Meet for RSVPs and the bring list.')}</p><button id="refresh-meetings" class="text-button">Load meeting details</button></div>`}</div>${detail?meetingControls(m,index):''}<div class="meeting-actions"><button ${index===0?'id="meeting-calendar"':''} data-meeting-calendar="${esc(m.id)}" class="secondary">${icon('cal')} Add to calendar</button>${m.location?`<a class="secondary" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(m.location)}" target="_blank" rel="noopener">${icon('pin')} Directions</a>`:''}</div><details class="meeting-extra-actions"><summary class="text-button">Share, hosting, and safety</summary><button class="text-button" data-card-kind="meeting" data-card-id="${esc(m.id)}">${icon('share')} Share card link</button>${isHost()?`<div class="meeting-host-actions"><button class="text-button" data-edit-meeting="${esc(m.id)}">Edit gathering</button><details><summary class="text-button">Cancel gathering</summary><p>Cancel this club night for everyone?</p><button class="secondary danger" data-cancel-meeting="${esc(m.id)}">Yes, cancel gathering</button></details></div>`:''}${controls('meeting',m.id,m.title)}</details></article>`;}).join('')||`<div class="empty-meetings">${spot('calendar',58)}<h3>A date to look forward to.</h3><p>${isHost()?'Pick a night, and give everyone a reason to turn one more page.':'Your host will share the next club night here.'}</p>${isHost()?'<button id="new-meeting" class="primary">Schedule a gathering</button>':''}</div>`}</section>`;}
function localDate(date:Date){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
function renderMeetingForm(){const year=calendarMonth.getFullYear(),month=calendarMonth.getMonth(),days=new Date(year,month+1,0).getDate(),offset=new Date(year,month,1).getDay();return form('room-meeting',`<div class="meeting-calendar-card"><div class="calendar-heading"><strong>${esc(calendarMonth.toLocaleDateString([],{month:'long',year:'numeric'}))}</strong><button id="calendar-prev" type="button" aria-label="Previous month">${icon('back')}</button><button id="calendar-next" type="button" aria-label="Next month">${icon('chev')}</button></div><div class="calendar-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>`<span class="calendar-weekday">${d}</span>`).join('')}${'<span></span>'.repeat(offset)}${Array.from({length:days},(_,i)=>{const date=localDate(new Date(year,month,i+1));return `<button type="button" data-calendar-date="${date}" aria-label="${esc(new Date(year,month,i+1).toLocaleDateString([],{dateStyle:'full'}))}" aria-pressed="false">${i+1}</button>`;}).join('')}</div></div><div class="meeting-time-chips" role="group" aria-label="Meeting time">${['18:00','18:30','19:00','19:30','20:00'].map(time=>`<button type="button" data-meeting-time="${time}" aria-pressed="false">${Number(time.split(':')[0])-12}:${time.split(':')[1]} PM</button>`).join('')}</div>${label('Date and time','starts',editingMeeting?localDate(new Date(editingMeeting.starts_at))+'T'+new Date(editingMeeting.starts_at).toTimeString().slice(0,5):localDate(new Date())+'T19:30','id="meeting-starts" type="datetime-local" required')}${label('Meeting place, members only','location',editingMeeting?.location||'','required maxlength="500"')}${label('Meeting title','title',editingMeeting?.title||'','required maxlength="140"')}${label('Read through page, optional','stop',editingMeeting?.stop_page==null?'':String(editingMeeting.stop_page),'type="number" min="0" step="1"')}<p class="small">${icon('lock')} The date and place stay inside your club.</p><p class="small">${editingMeeting?'A new time starts a fresh bowl for everyone in the club now. Saved takes go back to their writers.':'Everyone in the club now can write for this night. If a friend joins later, change the time to start a fresh bowl.'}</p>`+submit(editingMeeting?'Save meeting':'Schedule gathering'));}
function renderMoment(){
 if(page==='winner'){
 const tally=votes[winnerVote?.id],selected=tally?.options.find(o=>o.optionId===winnerVote?.winner_option);
 const title=selected?bookTitle(selected.bookId):'A new chapter together.';
 return `<div class="club-moment winner-moment"><p class="eyebrow">The table has spoken</p><div class="winner-cover">${bookCover(selected?.bookId,title)}${art('b-cheer','winner-art')}</div><h1 id="detail-title" tabindex="-1">${esc(title)}</h1>${selected?`<p>Chosen with ${selected.count} of ${tally?.total||0} votes.</p>`:''}<div class="winner-tallies">${tally?.options.map(o=>`<div><span>${esc(bookTitle(o.bookId))}</span><i style="--vote-fill:${Math.max(3,tally.total?o.count/tally.total*100:0)}%"></i><strong>${o.count}</strong></div>`).join('')||''}</div><button id="moment-continue" class="primary">Start this book</button></div>`;
 }
 const started=page==='started',book=home?.current_book;
 return `<div class="club-moment"><p class="eyebrow">${started?'It’s official':'You’re in'}</p><h1 id="detail-title" tabindex="-1">${started?esc(home!.club.name)+' is open.':'Welcome to '+esc(home!.club.name)+'.'}</h1>${art(started?'crown':'laugh','moment-art')}${started?`<div class="moment-card"><h2>Next: get your people in.</h2><ol><li>Send the club to your group chat</li><li>Pick the first book, or start a vote</li><li>Set the first club night</li></ol></div><button id="moment-share" class="primary">${icon('share')} Send to the group chat</button><button id="moment-continue" class="text-button">I’ll do it later</button>`:`${book?`<div class="moment-card first-book">${bookCover(book.id,book.title)}<div><p class="eyebrow">Your first book</p><h2>${esc(book.title)}</h2><p>${esc((book.authors||[]).join(', '))}</p></div></div>`:'<div class="moment-card"><h2>A chair with your name on it.</h2><p>Your books, votes, and club nights are all here.</p></div>'}<button id="moment-continue" class="primary">Open the club</button>`}</div>`;
}
function renderVotes(){return `<section class="room-votes"><header class="community-hero vote-hero">${art('cheer','community-hero-art')}<div><h2>What’s next, friends?</h2></div></header><p class="small vote-privacy">Choose one book. Votes are anonymous.</p>${home!.votes.map(v=>{const tally=votes[v.id];return `<article class="vote-card ${v.status==='open'?'':'vote-closed'}"><p class="eyebrow">${v.status==='open'?'Closes':'Closed'} ${esc(new Date(v.closes_at).toLocaleDateString([],{weekday:'long',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'}))}</p>${tally?.options.map(o=>`<div class="vote-option community-card ${tally.myOptionId===o.optionId?'my-vote':''}">${bookCover(o.bookId,bookTitle(o.bookId))}<div class="vote-option-info"><h3>${esc(bookTitle(o.bookId))}</h3><p class="vote-author">${esc(findBook(o.bookId)?.a||classicBooks[o.bookId]?.author||'')}</p>${recommendations.find(r=>r.book.id===o.bookId)?`<p class="vote-reason">${icon('spark')} Because you loved ${esc(recommendations.find(r=>r.book.id===o.bookId).becauseBook.title)}</p><p class="vote-evidence">★ Clubs like yours gave it ${recommendations.find(r=>r.book.id===o.bookId).meanHearts.toFixed(1)}</p>`:''}<p class="vote-tally"><strong>${o.count}</strong> ${o.count===1?'vote':'votes'}${tally.myOptionId===o.optionId?' · Your choice':''}</p>${v.status==='open'?`<button class="secondary" data-vote="${v.id}" data-ballot="${o.optionId}" aria-label="Choose ${esc(bookTitle(o.bookId))}" aria-pressed="${tally.myOptionId===o.optionId}">${tally.myOptionId===o.optionId?icon('check'):'Choose this book'}</button>`:''}</div></div>`).join('')||'<p>Vote totals are unavailable. Reopen your club to try again.</p>'}<div class="vote-more"><span class="vote-nomination">Your host adds books before voting opens.</span><button id="up-next" class="text-button">More in up next for you ${icon('chev')}</button></div><button class="primary vote-send" data-card-kind="vote" data-card-id="${esc(v.id)}">${icon('share')} ${v.status==='open'?'Vote, then share to the chat':'Share our next read'}</button>${isHost()&&v.status==='open'?`<details class="vote-host-tools"><summary class="text-button">Hosting and safety</summary><p class="small">${tally?.total||0} votes cast. Only the totals are shared.</p><button class="text-button" data-close-vote="${v.id}">Close vote and set winning book</button><details><summary class="tie-summary">Choose a leading book to settle a tie</summary><p class="small">Only a book with the most votes can win.</p>${tally?.options.filter(o=>o.count===Math.max(...tally.options.map(o=>o.count))).map(o=>`<button class="secondary" data-vote="${v.id}" data-winner="${o.optionId}">Read ${esc(bookTitle(o.bookId))}</button>`).join('')}</details>${controls('vote',v.id,'Book vote')}</details>`:`<div class="vote-host-tools">${controls('vote',v.id,'Book vote')}</div>`}</article>`;}).join('')||`<div class="community-card empty-room">${art('peek','empty-room-art')}<p>Your next great debate starts here. The host can open a vote with two to four books.</p></div>`}</section>${isHost()&&!home!.votes.some(v=>v.status==='open')?`<section class="community-card"><h2>Put it to the table</h2>${form('room-vote',pickBooks('books',true)+label('Voting closes','closes','','type="datetime-local" required')+submit('Open an anonymous vote'))}</section>`:''}`;}

function renderRequests(){return requests.length?`<div class="join-queue community-card"><div class="section-title"><h2>${requests.length} ${requests.length===1?'reader wants':'readers want'} to join</h2><span class="host-badge">Host</span></div>${requests.map(r=>`<article class="request-card"><div class="request-reader">${avatar(r.first_name)}<div><h3>${safeName(r.first_name)}</h3><p>${esc(r.note||'Ready for a new chapter.')}</p></div></div><div class="button-row"><button class="secondary" data-decide="${r.id}" data-approve="false">Not now</button><button class="primary" data-decide="${r.id}" data-approve="true">Say yes</button></div>${controls('request',r.id,r.first_name)}</article>`).join('')}</div>`:'';}
function renderManage(){return `${renderReports()}<section><h2>New readers at the door</h2>${renderRequests()||'<div class="community-card"><p>All caught up. New requests will appear here.</p></div>'}</section><section class="invite-panel"> <h2>Invite a friend</h2><p>Make room for your people. Anyone with your code can join this club.</p><div class="invite-ticket"><span class="community-label">Club code</span>${invite?`<p id="invite-code" class="invite-code">${esc(invite)}</p><p class="small">Twenty uses · Seven days</p>`:`<p class="invite-code invite-code-placeholder">A chair for a friend</p><p class="small">Create a fresh code to invite your readers.</p>`}</div>${invite?`<button id="share-invite" class="primary">${icon('share')} Share invitation</button>`:''}<button id="rotate-invite" class="${invite?'text-button':'primary'}">${invite?'Replace invite code':'Create invite code'}</button></section><section class="community-card"><div class="section-title">${spot('books',34)}<h2>Choose our book</h2></div>${form('room-book',pickBooks('book',false,String(drafts[draftKey('room-book')]?.book||''))+submit('Set current book'))}</section><section class="schedule-panel"><div class="section-title">${spot('calendar',34)}<h2>Make a date of it</h2></div><p>Choose the date, time, and place for your next club night.</p><button id="new-meeting" class="primary">New meeting</button></section><section class="community-card"><h2>Club city</h2><details><summary class="tie-summary">Correct our city</summary><p class="small">Choose a city shown in Near me to publish in discovery. This changes the city center only. Meeting places stay private.</p>${form('room-city',label('City','city',home!.club.city,'required maxlength="80"')+label('State abbreviation','state',home!.club.state,'required pattern="[A-Za-z]{2}" maxlength="2"')+submit('Save club city'))}</details></section><section class="community-card"><h2>Club visibility</h2>${form('room-visibility',visibility(home!.club.visibility)+submit('Save visibility'))}</section>`;}

let privateGeneration=0;
const privateScope=()=>({generation:privateGeneration,user:client.user?.id,club:home?.club.id});
const scopeMatches=(scope:ReturnType<typeof privateScope>)=>scope.generation===privateGeneration&&scope.user===client.user?.id&&scope.club===home?.club.id;
let threadResource:{id:string;parent_id:string|null}|undefined;
const threadReference=()=>thread?{id:thread.id,parent_id:thread.parent_id}:threadResource;

const signature=()=>account?.display_name?.trim()||home?.members.find(m=>m.user_id===client.user?.id)?.display_name?.trim()||'';
const teaBook=()=>home?.current_book;
let reading:Reading|null=null,takes:Take[]=[],replies:Take[]=[],thread:Take|null=null,replyParent:Take|null=null;
let teaError='',readingError='',featureError='',teaMore=false,replyMore=false;
let notifications:ClubNotification[]=[],notificationMore=false,reports:any[]=[],reportsError='';
let meetingDetails:Record<string,any>={},meetingErrors:Record<string,string>={},editingMeeting:any=null,remindersEnabled:boolean|null=null;
let card:Record<string,any>|null=null,actionBusy=false;
let pendingMessage:{kind:CardKind;id:string}|null=null;
// The bookmark a card or link pointed to, and the one just left ahead of its writer's own page.
let sealed:Sealed|null=null,sealedRead=0,lastLeft:{id:string;finish:boolean}|null=null,cardFinish=false;
function leaveSealed(){sealedRead++;sealed=null;if(pendingMessage?.kind==='bookmark')pendingMessage=null;}
const readingRequest=new ReadingRequest();
function clearFeatures(){lastLeft=null;library=null;recommendations=[];libraryError='';ratingBook=null;threadResource=undefined;reading=null;takes=[];replies=[];thread=null;replyParent=null;teaError='';readingError='';featureError='';teaMore=false;replyMore=false;notifications=[];reports=[];reportsError='';meetingDetails={};meetingErrors={};editingMeeting=null;remindersEnabled=null;card=null;}
function requiredReason(reason:string){if(!reason)throw Error('Tell us why you’re reporting this content.');return reason;}
async function loadLibrary(){const scope=privateScope();libraryError='';try{const result=await fetchLibrary((name,args)=>client.rpc(name,args),scope.club!);if(scopeMatches(scope))library=result;}catch{if(!client.user)throw Error('Your session ended. Sign in again to continue.');if(!scopeMatches(scope))return;library=null;libraryError='Our shelf could not load. Check your connection, and try again.';}}
async function loadRecommendations(){const scope=privateScope();libraryError='';try{const result=await fetchRecommendations((name,args)=>client.rpc(name,args),scope.club!);if(scopeMatches(scope))recommendations=result;}catch{if(!client.user)throw Error('Your session ended. Sign in again to continue.');if(!scopeMatches(scope))return;recommendations=[];libraryError='The next reads could not load. Check your connection, and try again.';}}
async function loadReading(){const scope=privateScope();reading=null;readingError='';try{const result=await client.rpc('bookish_bookmark_place',{p_club:scope.club});if(scopeMatches(scope))reading=result;}catch{if(scope.generation!==privateGeneration)return;if(!client.user)throw Error('Your session ended. Sign in again to continue.');readingError='Your bookmark could not load. Try again.';}}
// Refresh earlier pages too. A progress correction can revoke previously visible rows.
async function bookmarkPage(club:string,book:string,parent:string|null,previous:number){
 const wanted=previous+30;
 const rows:Take[]=[];
 for(let offset=0;offset<=10000&&rows.length<=wanted;){
  const limit=Math.min(100,wanted+1-rows.length);
  const batch:Take[]=await client.rpc('bookish_bookmarks',{p_club:club,p_book:book,p_parent:parent,p_limit:limit,p_offset:offset});
  if(!batch.every(signed))throw Error('Refresh your bookmarks.');
  rows.push(...batch);
  if(batch.length<limit)break;
  offset+=batch.length;
 }
 return {items:rows.slice(0,wanted),more:rows.length>wanted};
}
let teaRead=0;
async function loadTea(append=false){
 const scope=privateScope(),book=teaBook()?.id,request=++teaRead;
 teaError='';teaMore=false;
 if(!book){takes=[];return;}
 try{
  const result=await bookmarkPage(scope.club!,book,null,append?takes.length:0);
  if(request!==teaRead||!scopeMatches(scope)||book!==teaBook()?.id)return;
  takes=result.items;teaMore=result.more;if(takes.some(t=>t.id===lastLeft?.id))lastLeft=null;
 }catch{
  if(request!==teaRead||scope.generation!==privateGeneration)return;
  if(!client.user)throw Error('Your session ended. Sign in again to continue.');
  takes=[];teaError='We couldn’t load your bookmarks. Check your connection and try again.';
 }
}
async function loadReplies(append=false){
 if(!thread)return;
 const scope=privateScope(),target=thread,book=teaBook().id;
 if(append){
  const current=await fetchTake(target);
  if(!current)throw Error('This conversation is unavailable.');
  if(!scopeMatches(scope)||thread?.id!==target.id)return;
  thread=current;
 }
 const result=await bookmarkPage(scope.club!,book,target.id,append?replies.length:0);
 if(!scopeMatches(scope)||thread?.id!==target.id)return;
 replies=result.items;replyMore=result.more;
}
async function loadMeetings(){const scope=privateScope();await Promise.all(upcomingMeetings().map(async m=>{delete meetingDetails[m.id];delete meetingErrors[m.id];try{const detail=await client.rpc('bookish_meeting_detail',{p_meeting:m.id});if(scopeMatches(scope))meetingDetails[m.id]=detail;}catch{if(scope.generation!==privateGeneration)return;if(!client.user)throw Error('Your session ended. Sign in again to continue.');meetingErrors[m.id]='RSVPs and the bring list could not load. Try again.';}}));}
async function loadReports(){if(!isHost())return;const scope=privateScope();try{const result=await client.rpc('bookish_bookmark_reports',{p_club:scope.club});if(scopeMatches(scope)){reports=result;reportsError='';}}catch{if(scope.generation!==privateGeneration)return;if(!client.user)throw Error('Your session ended. Sign in again to continue.');reports=[];reportsError='The report queue could not load.';}}
async function loadPreferences(){const scope=privateScope();remindersEnabled=null;if(!home)return;const rows=await client.read('bookish_members',`select=meeting_reminders&club_id=eq.${encodeURIComponent(scope.club!)}&user_id=eq.${encodeURIComponent(scope.user!)}`);if(scopeMatches(scope))remindersEnabled=rows[0]?.meeting_reminders??true;}
async function loadNotifications(append=false){const scope=privateScope();const rows:ClubNotification[]=await client.rpc('bookish_club_notices',{p_limit:50,p_offset:append?notifications.length:0});if(!scopeMatches(scope))return;const safe=rows.filter(n=>n.kind!=='new_take');notifications=append?[...notifications,...rows.filter(r=>!notifications.some(n=>n.id===r.id))]:safe;notificationMore=rows.length===50;}
const featureIDs=['open-menu','club-privacy','our-shelf','up-next','rate-book','widgets','refresh-library','new-take','cancel-take','reply-take','refresh-tea','more-tea','more-replies','log-page','share-reading','refresh-reading','open-notifications','more-notifications','mark-all-read','club-reminders','refresh-preferences','refresh-reports','send-message-card','send-imessage-card','open-message-club','refresh-meetings','retry-sealed'];
function featureHandles(b:HTMLElement){return featureIDs.includes(b.id)||!!(b.dataset.seal||b.dataset.sip||b.dataset.thread||b.dataset.pageStep||b.dataset.rsvp||b.dataset.claim||b.dataset.editMeeting||b.dataset.cancelMeeting||b.dataset.moderate||b.dataset.notification||b.dataset.cardKind||b.dataset.messageClub||b.dataset.roomNav||b.dataset.rateBook||b.dataset.suggestBook||b.dataset.ratingAction);}
const unsendable:Record<string,string>={
 gone:'This bookmark is no longer in your club, so it can’t be sent anymore.',
 outside:'You’re not in this club anymore, so this bookmark can’t be sent.',
 past:'Your club has finished that read, so this bookmark can’t be sent anymore.',
};
// Whether your own bookmark can go out right now. A withdrawn one clears its preview and says why.
// Null means the reader has already moved on, so nothing should happen.
async function sendable(id:string):Promise<any>{
 const from=page;let mark:any;
 try{mark=await client.rpc('bookish_sealed_bookmark',{p_id:id});}
 catch(e){
  if(!client.user)throw e;
  if(page!==from)return null;
  throw Error('We couldn’t check on your bookmark, so nothing was sent. Check your connection, then try again.');
 }
 if(page!==from)return null;
 if(mark?.mine&&['open','sealed'].includes(mark.state))return mark;
 const why=unsendable[mark?.state]||'This bookmark can’t be sent anymore.';
 card=null;if(lastLeft?.id===id)lastLeft=null;page='home';tabHome='tea';
 try{
  if(mark?.state==='outside')await reload();
  else if(mark?.state==='past')await openHome(home!.club.id);
  else await loadTea();
 }catch(e){
  if(!client.user)throw e;
  takes=[];teaError='We couldn’t load your bookmarks. Check your connection and try again.';
 }
 if(!home){
  page=null;const d=document.querySelector<HTMLDialogElement>('#detail');if(d){delete d.dataset.community;d.close();}
  redraw();toast(why);return null;
 }
 throw Error(why);
}
async function featureClick(b:HTMLElement){
 if(!featureHandles(b))return false;if(actionBusy)return true;actionBusy=true;featureError='';b.setAttribute('aria-busy','true');
 try{
  const id=b.id;
  if(b.dataset.roomNav){page=null;const dialog=document.querySelector<HTMLDialogElement>('#detail');if(dialog){delete dialog.dataset.community;dialog.close();}document.querySelector<HTMLElement>(`.tabs [data-tab=${b.dataset.roomNav}]`)?.click();}
  if(id==='open-menu'){page='menu';show();}
  if(id==='club-privacy'){page='privacy';show();}
  if(id==='our-shelf'){await loadLibrary();page='shelf';show();}
  if(id==='up-next'){await loadRecommendations();page='recommendations';show();}
  if(id==='rate-book'||b.dataset.rateBook){await loadLibrary();ratingBook=b.dataset.rateBook?library?.books.find((e:any)=>e.book.id===b.dataset.rateBook)?.book:home?.current_book;if(!ratingBook)throw Error('Choose a club book first.');page='rating';show();}
  if(id==='refresh-library'){if(page==='recommendations')await loadRecommendations();else await loadLibrary();show();}
  if(id==='widgets'){page='widgets';show();}
  if(b.dataset.suggestBook){const candidate=recommendations.find(r=>r.book.id===b.dataset.suggestBook);if(candidate)await shareBookSuggestion(candidate.book.title);}
  if(b.dataset.ratingAction){report={kind:'rating',id:b.dataset.ratingAction,label:'A take from our shelf'};page='report';show();}

  if(id==='new-take'){threadResource=undefined;thread=null;replies=[];replyParent=null;page='composer';show();}
  if(id==='cancel-take'){
   const f=document.querySelector<HTMLFormElement>('#room-take');if(f)rememberDraft(f);
   const parent=replyParent;replyParent=null;thread=null;replies=[];page='home';tabHome='tea';
   await loadTea();
   if(parent){thread=await fetchTake(parent);if(thread){await loadReplies();page='thread';}}
   show();
  }
  if(id==='reply-take'&&thread){replyParent=thread;page='composer';show();}
  if(id==='refresh-tea'||id==='more-tea'){await Promise.all([loadReading(),loadTea(id==='more-tea')]);show();}
  if(id==='more-replies'){await loadReplies(true);show();}

  if(b.dataset.sip){await client.rpc('bookish_sip_bookmark',{p_take:b.dataset.sip,p_sip:b.dataset.sipped!=='true'});await loadTea();if(page==='thread'&&thread){const target={id:thread.id,parent_id:thread.parent_id};threadResource=target;thread=null;replies=[];thread=await fetchTake(target);if(!thread){page='home';tabHome='tea';throw Error('This conversation is no longer available.');}await loadReplies();}show();}
  if(b.dataset.thread){const selected=takes.find(t=>t.id===b.dataset.thread)||replies.find(t=>t.id===b.dataset.thread);if(!selected)throw Error('Reopen Bookmarks to find this conversation.');threadResource={id:selected.id,parent_id:selected.parent_id};thread=null;replies=[];replyParent=null;page='home';tabHome='tea';const fresh=await fetchTake({id:selected.id,parent_id:selected.parent_id});if(!fresh){await loadTea();throw Error('This conversation is no longer available.');}thread=fresh;await loadReplies();if(thread?.id!==fresh.id)return true;if(!replies.length&&!fresh.reply_count){replyParent=fresh;page='composer';}else page='thread';show();}
  if(id==='log-page'){if(!home?.current_book)throw Error('Choose a club book first.');page='log';show();}
  if(id==='refresh-reading'){await loadReading();show();}
  if(id==='share-reading'){await client.rpc('bookish_share_reading',{p_club:home!.club.id,p_share:!reading?.sharing});await loadReading();show();}



  if(b.dataset.pageStep){const f=document.querySelector<HTMLFormElement>('#room-reading')!,input=f.elements.namedItem('page') as HTMLInputElement;input.value=String(Math.max(0,Math.min(home?.current_book?.pages||100000,Number(input.value)+Number(b.dataset.pageStep))));input.dispatchEvent(new Event('input'));}
  if(id==='open-notifications'){await loadNotifications();page='notifications';show();}
  if(id==='more-notifications'){await loadNotifications(true);show();}
  if(id==='mark-all-read'){await client.rpc('bookish_mark_notifications_read',{p_id:null});await loadNotifications();show();}
  if(b.dataset.notification){const n=notifications.find(n=>n.id===b.dataset.notification);if(!n||n.kind==='new_take')return true;await client.rpc('bookish_mark_notifications_read',{p_id:n.id});await openHome(n.club_id);page='home';tabHome=n.kind==='vote_opened'?'votes':n.kind==='join_request'&&isHost()?'manage':'meet';if(tabHome==='meet')await loadMeetings();if(tabHome==='manage')await loadReports();show();}
  if(id==='club-reminders'){await client.rpc('bookish_reminder_preferences',{p_club:home!.club.id,p_enabled:!remindersEnabled});remindersEnabled=!remindersEnabled;show();}
  if(id==='refresh-preferences'){await loadPreferences();show();}
  if(id==='refresh-meetings'){await loadMeetings();show();}
  if(b.dataset.rsvp){await client.rpc('bookish_rsvp',{p_meeting:b.dataset.meeting,p_response:b.dataset.rsvp});await loadMeetings();show();}
  if(b.dataset.claim){try{await client.rpc('bookish_claim_bring_item',{p_item:b.dataset.claim,p_claim:b.dataset.release!=='true'});}catch{await loadMeetings();throw Error('That item may have been claimed. The bring list is refreshed.');}await loadMeetings();show();}
  if(b.dataset.editMeeting){editingMeeting=home!.meetings.find(m=>m.id===b.dataset.editMeeting);delete drafts[draftKey('room-meeting')];calendarMonth=new Date(editingMeeting.starts_at);page='meeting';show();}
  if(b.dataset.cancelMeeting){const m=home!.meetings.find(m=>m.id===b.dataset.cancelMeeting);await client.rpc('bookish_edit_meeting',{p_meeting:m.id,p_starts:m.starts_at,p_title:m.title,p_location:m.location,p_stop:m.stop_page??null,p_cancel:true});await openHome(home!.club.id);tabHome='meet';await loadMeetings();show();toast('The gathering is cancelled.');}
  if(id==='refresh-reports'){await loadReports();show();}
  if(b.dataset.moderate){await client.rpc('bookish_moderate_bookmark',{p_take:b.dataset.moderate,p_action:b.dataset.action});await loadReports();await loadTea();show();}
  if(id==='retry-sealed'&&sealed)await openBookmark(sealed.id);
  if(b.dataset.seal){
   const mark=await sendable(b.dataset.seal);
   if(mark){card={kind:'bookmark',id:b.dataset.seal,from:mark.from,sealed:true};cardFinish=mark.finish_only===true;page='card';show();}
  }
  if(b.dataset.cardKind&&b.dataset.cardKind!=='take'){card=await client.rpc('bookish_message_card',{p_kind:b.dataset.cardKind,p_id:b.dataset.cardId});page='card';show();}
  // The preview can sit open while the bookmark is taken back, so ask again right before anything goes out.
  if(['send-imessage-card','send-message-card'].includes(id)&&card?.kind==='bookmark'&&!await sendable(card.id))return true;
  if(id==='send-imessage-card'&&isIOS&&card){const sent=await MessageCards.share({card});if(sent?.status==='failed')throw Error('Messages couldn’t send it. Try again, or share a link.');if(sent?.status==='sent'&&card.kind==='bookmark')toast('Sent, and still sealed.');}
  if(id==='send-message-card'&&card){const resource=new URL(messageLink(card.kind,card.id));try{await shareCard(card.kind,`https://meetbookish.com/app/#message=${card.kind}/${resource.pathname.split('/').pop()}`,card.from);toast('Card link ready for your group chat.');}catch(e){if((e as Error)?.name==='NotAllowedError')throw Error('That took a moment. Tap once more to share it.');if(!isShareCancellation(e))throw e;}}
  if(b.dataset.messageClub){await openHome(b.dataset.messageClub);await followLink();}
 }catch(e){featureError=(e as Error).message;if(!client.user)community.recoverAuth();else{if(page==='thread'){thread=null;replies=[];replyParent=null;}show();}}finally{actionBusy=false;b.removeAttribute('aria-busy');}
 return true;
}
async function featureSubmit(f:HTMLFormElement,values:FormData,get:(n:string)=>string){
 if(f.id==='room-take'){
  const scope=privateScope(),parent=replyParent;
  const payload=takePayload(home!.club.id,teaBook().id,get('body'),Number(get('page')),signature(),values.has('different')||!!reading?.different_edition,parent?.id||null);
  const left=await client.rpc('bookish_leave_bookmark',payload);
  if(!scopeMatches(scope))return true;
  delete drafts[draftKey(f.id)];
  replyParent=null;
  if(!parent)lastLeft=left?.id?{id:left.id,finish:payload.p_different}:null;
  await loadTea();
  if(!scopeMatches(scope))return true;
  page='home';tabHome='tea';
  if(parent){
   try{
    thread=await fetchTake(parent);
    if(thread){await loadReplies();page='thread';}
   }catch{thread=null;replies=[];teaError='Your reply was saved. Refresh to read the conversation.';}
  }
  if(scopeMatches(scope)){show();toast(!reading?.my_finished&&payload.p_different?'Saved. It opens when you finish the book.':payload.p_page>(reading?.my_page||0)&&!reading?.my_finished?'Saved. It opens when you reach that page.':parent?'Reply posted.':'Bookmark posted.');}
  return true;
 }
 if(f.id==='room-reading'){const payload=readingRequest.values(home!.club.id,home!.current_book.id,Number(get('page')),values.has('finished'),values.has('dnf'),values.has('different'));await client.rpc('bookish_log_bookmark_page',{...payload,p_different:values.has('different')});readingRequest.clear();delete drafts[draftKey(f.id)];await Promise.all([loadReading(),loadTea()]);if(sealed){await openBookmark(sealed.id,true);return true;}page='home';tabHome='tea';show();toast('Your page is saved.');return true;}
 if(f.id==='room-bring'||f.id.startsWith('room-bring-')){await client.rpc('bookish_add_bring_item',{p_meeting:get('meeting'),p_label:get('label')});delete drafts[draftKey(f.id)];await loadMeetings();show();return true;}
 return false;
}
function bindFeatureForms(d:HTMLElement){const terms=d.querySelector<HTMLFormElement>('#account-terms');if(terms)terms.addEventListener('invalid',()=>{terms.querySelector<HTMLDetailsElement>('details')!.open=true;},true);
 const rating=d.querySelector<HTMLFormElement>('#room-rating');if(rating){const sync=()=>{const chosen=Number((rating.querySelector('input[name=hearts]:checked') as HTMLInputElement)?.value||0);rating.querySelectorAll<HTMLElement>('.heart-picker label').forEach((el,i)=>el.querySelector('path')?.setAttribute('fill',i<chosen?'#f3a6c2':'#fffdff'));rating.querySelector('output')!.textContent=ratingLabel(chosen);rememberDraft(rating);};rating.onchange=sync;rating.oninput=()=>rememberDraft(rating);sync();}
 const privacy=d.querySelector<HTMLFormElement>('#room-privacy');if(privacy)privacy.onchange=()=>{const v=(privacy.querySelector('input:checked') as HTMLInputElement)?.value||'private';privacy.querySelector('button[type=submit]')!.textContent='Keep it '+v.charAt(0).toUpperCase()+v.slice(1);};

 const take=d.querySelector<HTMLFormElement>('#room-take');
 if(take){
  const body=take.elements.namedItem('body') as HTMLTextAreaElement;
  const update=()=>{d.querySelector('#take-count')!.textContent=String([...body.value].length);rememberDraft(take);};
  take.oninput=update;update();
 }
 const log=d.querySelector<HTMLFormElement>('#room-reading');if(log){const pageInput=log.elements.namedItem('page') as HTMLInputElement,finished=log.elements.namedItem('finished') as HTMLInputElement,dnf=log.elements.namedItem('dnf') as HTMLInputElement;const update=()=>{log.querySelector('button[type=submit]')!.textContent=finished.checked?'Log finished':dnf.checked?'Save my DNF':`Save p. ${pageInput.value}`;rememberDraft(log);};log.onchange=update;pageInput.oninput=update;finished.onchange=()=>{if(finished.checked){dnf.checked=false;if(home?.current_book.pages)pageInput.value=String(home.current_book.pages);}update();};dnf.onchange=()=>{if(dnf.checked)finished.checked=false;update();};update();}
}
function featureBody():string|null{
 if(page==='menu')return menuView(clubs,!!home,isHost());
 if(page==='privacy')return privacyView(home!.club.visibility||'private',invite,isHost());
 if(page==='rating')return ratingView(ratingBook,library?.books.find((e:any)=>e.book.id===ratingBook?.id),libraryError,upcomingMeetings()[0]);
 if(page==='shelf')return shelfView(library,libraryError);
 if(page==='recommendations')return recommendationsView(recommendations,libraryError,(home?.votes||[]).filter(v=>v.status==='open').flatMap(v=>votes[v.id]?.options.map(o=>o.bookId)||[]));
 if(page==='widgets')return widgetsView(home?.current_book,reading,upcomingMeetings()[0]);

 if(page==='composer')return composerView(teaBook(),reading,replyParent,signature());
 if(page==='log')return logView(home!.current_book,reading);
 if(page==='thread')return `<div class="bookmark-thread">
  ${thread?takeCard(thread,signature(),true):''}
  ${thread?`<button id="reply-take" class="bookmark-action">${canSign(signature())?'Reply as '+esc(signature()):'Reply'}</button>`:''}
  ${replies.length?'<h2>Replies</h2>':''}${replies.map(r=>takeCard(r,signature())).join('')}
  ${replyMore?'<button id="more-replies" class="secondary">More replies</button>':''}</div>`;
 if(page==='notifications')return notificationsView(notifications,notificationMore);
 if(page==='sealed')return sealed?sealedView(sealed,{page:sealed.club_id&&!reading?.my_finished?reading?.my_page:undefined,home:!!home,club:clubs[0]?.id,email:client.user?.email}):'';
 if(page==='card')return card?.kind==='bookmark'?sealedCardView(card.from,isIOS,cardFinish):cardView();
 if(page==='message')return `<h1>Open your reading room.</h1><p>${clubs.length?'Choose your club to open your reading room. Your bookmark and club access still apply.':'Your club cards start here.'}</p>${clubs.map(c=>`<button class="secondary" data-message-club="${esc(c.id)}">${esc(c.name)}</button>`).join('')||'<p>You’re not in a club yet. Join with a code from its host, or start your own.</p><button id="redeem-invite" class="primary">I have an invite code</button><button id="create-club" class="secondary">Start a club</button>'}`;
 return null;
}
function renderPreferences(){return `<div class="settings-groups club-preferences"><p class="community-label">In my clubs</p><div class="settings-group"><div class="settings-row sharing-row"><span><strong>Share my page with the club</strong><small>Off keeps your reading log private. Signed posts still show their page.</small></span><button id="share-reading" role="switch" aria-checked="${!!reading?.sharing}" aria-label="Share my bookmark" ${!reading?'disabled':''}></button></div><div class="settings-row"><span><strong>Seal spoilers</strong><small>Takes close past your page. Always on.</small></span><span class="always-sealed" aria-label="Always on">${icon('lock')}</span></div><div class="settings-row sharing-row"><span><strong>Meeting reminder</strong><small>Day before, when you RSVP Going or Maybe.</small></span><button id="club-reminders" role="switch" aria-checked="${!!remindersEnabled}" aria-label="Club night email reminders" ${remindersEnabled===null?'disabled':''}></button></div><button class="settings-row" data-room-nav="saved"><span><strong>Device reminders</strong><small>Manage the reminders you saved.</small></span>${icon('chev')}</button>${isHost()||isIOS?`<button id="${isHost()?'club-privacy':'widgets'}" class="settings-row"><span><strong>${isHost()?'Club privacy':'Widgets'}</strong><small>${isHost()?'Who can find and join your club.':'A little Bookish on your Home Screen.'}</small></span>${icon('chev')}</button>`:''}</div>${remindersEnabled===null?'<button id="refresh-preferences" class="text-button">Load reminder preference</button>':''}</div>`;}

function renderReports(){return `<section class="host-reports"><h2>Keep the table kind</h2><p>Review reported bookmarks you’ve reached.</p>${reportsError?`<p role="status">${esc(reportsError)}</p><button id="refresh-reports" class="secondary">Try again</button>`:reports.map(r=>`<article class="community-card"><p class="take-body">${r.body===null?'Sealed past your bookmark.':esc(r.body)}</p><p>Report: ${esc(r.reason)}</p><p class="small">Review by ${esc(new Date(r.due_at).toLocaleString())}</p><button class="secondary" data-moderate="${esc(r.take_id)}" data-action="hide">Hide take</button><button class="text-button" data-moderate="${esc(r.take_id)}" data-action="dismiss">Dismiss report</button></article>`).join('')||'<p>All caught up. No takes need a host review.</p>'}</section>`;}
function cardView(){if(!card||card.kind==='take')return '';return `<p class="small">Share a link in any group chat. Club members can open it on iPhone, Android, or the web.</p><div class="message-card-preview">${card.kind==='meeting'?`<p class="eyebrow">Club night</p><h2>${esc(card.title)}</h2><p>${esc(new Date(card.starts_at).toLocaleString([],{dateStyle:'medium',timeStyle:'short'}))}</p><div class="card-counts">Yes · ${card.counts.yes} &nbsp; Maybe · ${card.counts.maybe} &nbsp; Can’t · ${card.counts.cant}</div><p>${card.open_items.map((i:any)=>esc(i.label)).join(', ')||'The bring list is covered.'}</p><footer>Are you coming?<small>Address for members only</small></footer>`:`<p class="eyebrow">Our next read</p><h2>Pick the next book.</h2>${card.options.map((o:any)=>`<div class="card-vote">${bookCover(o.book_id,bookTitle(o.book_id))}<strong>${esc(bookTitle(o.book_id))}</strong><span>${o.ballots}</span></div>`).join('')}<footer>Tap to choose a book<small>Votes are anonymous.</small></footer>`}</div><button id="send-message-card" class="primary">${icon('share')} Share card link</button>${isIOS?'<button id="send-imessage-card" class="secondary">Send an iMessage card</button>':''}<p class="small">Meeting addresses and individual votes stay inside your club.</p>`;}
// A finished vote or a welcome shows first. Its button then goes on to where the link pointed.
async function followLink(){if(page==='winner'||page==='approved')return;if(widgetIntent)applyWidgetIntent();else if(pendingMessage)await openMessageTarget();}
async function openMessageTarget(){if(!pendingMessage)return;const m=pendingMessage;if(m.kind==='bookmark'){await openBookmark(m.id);return;}await client.rpc('bookish_message_card',{p_kind:m.kind,p_id:m.id});if(m.kind==='meeting'){const detail=await client.rpc('bookish_meeting_detail',{p_meeting:m.id});if(detail.club_id!==home!.club.id)throw Error('Choose the club for this gathering.');meetingDetails[m.id]=detail;tabHome='meet';page='home';show();}else{if(!home!.votes.some(v=>v.id===m.id))throw Error('Choose the club for this vote.');tabHome='votes';page='home';show();}pendingMessage=null;}
// A card or a link only names a bookmark. The server says where it stands for this reader, and its
// words come from the same feed as every other bookmark, so tapping a card can't open it early.
async function openBookmark(id:string,here=false){
 const request=++sealedRead,logged=here;
 pendingMessage={kind:'bookmark',id};
 const settle=(next:Sealed)=>{sealed=next;if(next.state!=='outside')pendingMessage=null;page='sealed';show();if(logged&&next.state!=='offline')toast('Your page is saved.');};
 // A club still loading behind the tap must not draw itself over the bookmark.
 if(!here){privateGeneration++;sealed={id,state:'opening'};page='sealed';show();}
 try{
  if(!here)await reload();
  // The app coming back to the front can refresh the feed halfway through, so look again before giving up.
  for(let tries=0;tries<3;tries++){
   const mark=await client.rpc('bookish_sealed_bookmark',{p_id:id});
   if(request!==sealedRead)return;
   if(!mark?.state)break;
   if(!mark.club_id)return settle({...mark,id});
   if(!here||home?.club.id!==mark.club_id){
    await openHome(mark.club_id);
    if(request!==sealedRead)return;
    if(home?.club.id!==mark.club_id)break;
    here=true;
    // A welcome or a finished vote shows first. Its button comes back to followLink.
    if(['winner','approved'].includes(page!)){sealed=null;return;}
   }
   if(mark.state!=='open')return settle({...mark,id});
   const found=teaBook()?await fetchTake({id,parent_id:null}):null;
   if(request!==sealedRead)return;
   if(!found)continue;
   thread=found;threadResource={id,parent_id:null};
   await loadReplies();
   if(request!==sealedRead)return;
   if(thread?.id!==id)continue;
   leaveSealed();page='thread';show();if(logged)toast(`You made it. ${mark.mine?'Your':mark.from+'’s'} bookmark is open.`);
   return;
  }
  settle({id,state:'offline'});
 }catch{
  if(request!==sealedRead)return;
  if(client.user)return settle({id,state:'offline'});
  if(!community.recoverAuth()){sealed=null;afterAuth='message';page='auth';codeSent=false;show();}
 }
}
function meetingControls(m:any,index=0){const detail=meetingDetails[m.id];return `<div class="bring-list"><div class="section-title"><h3>The bring list</h3>${spot('tea',28)}</div><div class="bring-panel">${detail.bring_items.map((item:any)=>`<div class="bring-item"><img class="bring-spot" src="${appAsset('v3/bring-'+(/wine|red|white/i.test(item.label)?'wine':/cheese/i.test(item.label)?'cheese':/sweet|cookie/i.test(item.label)?'cookie':'pretzel')+'.png')}" alt=""><span><strong>${esc(item.label)}</strong><small>${item.claimed?esc(item.claimed_by===client.user!.id?'You':item.display_name||'Claimed by a reader'):'Still open'}</small></span>${item.claimed&&item.claimed_by!==client.user!.id?`<span class="bring-owner">${esc(item.display_name||'Claimed')}</span>`:''}${!item.claimed||item.claimed_by===client.user!.id?`<button class="text-button" data-claim="${esc(item.id)}" data-release="${item.claimed}">${item.claimed?'Release':'I’ll bring it'}</button>`:icon('check')}</div>`).join('')||'<p class="small">A book and your company are plenty.</p>'}${isHost()?`<details class="bring-add"><summary class="text-button">+ Add an item</summary><form id="${index===0?'room-bring':'room-bring-'+esc(m.id)}"><input type="hidden" name="meeting" value="${esc(m.id)}"><label><span class="field-label">Add to the bring list</span><input name="label" required maxlength="100" placeholder="Wine, snacks, or something sweet"></label>${submit('Add item')}</form></details>`:''}</div></div>`;}
function roomNavigation(){return `<nav class="room-bottom-nav" hidden aria-label="Main navigation">${[['club','Club'],['near','Near me'],['read','Read next'],['saved','Saved'],['me','Me']].map(([tab,title])=>`<button ${tab==='club'?'id="community-close" aria-current="page"':''} data-room-nav="${tab}">${icon(tab)}<span>${title}</span></button>`).join('')}</nav>`;}
async function fetchTake(target:{id:string;parent_id:string|null}):Promise<Take|null>{const scope=privateScope(),book=teaBook().id,request=teaRead;for(let offset=0;offset<=10000;offset+=100){const rows:Take[]=await client.rpc('bookish_bookmarks',{p_club:home!.club.id,p_book:book,p_parent:target.parent_id,p_limit:100,p_offset:offset});if(!scopeMatches(scope)||request!==teaRead)return null;const found=rows.find(t=>signed(t)&&t.id===target.id);if(found)return found;if(rows.length<100)break;}return null;}

function applyWidgetIntent(){const intent=widgetIntent;widgetIntent=null;page=intent==='log'&&home?.current_book?'log':'home';tabHome=intent==='meeting'?'meet':intent==='tea'?'tea':intent==='vote'?'votes':'home';if(tabHome==='meet')void loadMeetings().then(show);if(tabHome==='votes')void loadRecommendations().then(show);show();}
function syncWidgets(){if(!isIOS||!home||!client.user)return;const meeting=upcomingMeetings()[0],book=home.current_book;if(!book)return;const date=meeting?new Date(meeting.starts_at):null;void MessageCards.updateWidgets({snapshot:{readingTitle:book.title,page:reading?.my_page||0,totalPages:book.pages||0,stopPage:reading?.meeting_mark??null,friendsReading:reading?.members.length||0,meetingTitle:meeting?'Club night':null,meetingDetail:date?date.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):null,meetingDay:date?date.toLocaleDateString([],{weekday:'long'}):null,going:meetingDetails[meeting?.id]?.my_rsvp==='yes',newTakes:0,sealedTakes:0}}).catch(()=>{});}
