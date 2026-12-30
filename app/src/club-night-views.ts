import {bust,icon} from './design.ts';
import {esc} from './domain.ts';
import {appAsset} from './paths.ts';
import {stitch} from './tea.ts';

// Every question is safe before finishing. No details from the book required.
export const questions = [
 'Would you lend a book full of your notes?',
 'Would you let the person on your left pick your next three books?',
 'Have you ever checked how many pages were left in a chapter before getting out of bed?',
 'Would you buy a book just because the person ahead of you bought it?',
 'Should a borrowed book come back with the same bookmark in it?',
 'Would you read a stranger’s love letter if it fell out of a library book?',
 'Would you pay double for a book with your best friend’s notes in it?',
 'Is it rude to give someone a book you haven’t read?',
 'Would you cross out a typo in a library book?',
 'Would you start a book at midnight if you had a flight at six?',
 'Have you ever taken a book to a party in case things went badly?',
 'Would you trust a recommendation from someone who alphabetizes their spices?',
 'Could you pick your best friend’s bookshelf out of a lineup?',
 'Would you read a book with a sticker you couldn’t peel off?',
 'Does a good title get a bad first page a second chance?',
 'Would you rather miss your stop than stop mid-sentence?',
 'Is giving someone a self-help book an act of aggression?',
 'Would you keep a terrible book because the inscription was sweet?',
 'Have you ever packed more books than outfits?',
 'Would you invite an author to hear what we really think?',
 'Should the person who picks the book also bring snacks?',
 'Would you trade a signed first edition for an hour with its editor?',
 'Do you look at people’s bookshelves before you sit down?',
 'Would you date someone who dog-ears your pages?',
 'Is it fair to count a reread as this month’s pick?',
 'Would you let a friend delete one book from your shelf without telling you which?',
 'Have you ever practiced saying an author’s name before club night?',
 'Would you take a bath with a borrowed hardback?',
 'Should a bookshop have a shelf called “Call me when you get to page ten”?',
 'Would you read the same book twice if it meant you could read it with a friend?'
];

export type Screen='write'|'ready'|'card'|'hands'|'pass'|'menu'|'cover'|'safe'|'error'|'closed'|'unlock'|'returns'|'waiting'|'saved'|'withdrawn'|'moved';
export type NightView={
 screen:Screen; title:string; club:string; date:Date; name:string; pair:boolean;
 safe:boolean; body?:string; signature?:string; page?:number; question:number;
 writing?:boolean; turn?:number; bookmarkError?:boolean; problem?:string; saved?:boolean; setup?:boolean; reporting?:boolean; early?:boolean; hasBook?:boolean; alone?:boolean; host?:boolean; lines?:string[];
};
const memories=['Which scene would you have stayed in a little longer?', 'Who would you pull aside for a quiet word?', 'Which tiny detail are you still thinking about?', 'Where did you change your mind about someone?'];
const titles=['What book would you put straight into a friend’s hands?', 'What title would you pack for a rainy weekend?', 'Which book would you give your younger self?', 'What book would you buy again just to give it away?'];
const btn=(action:string,label:string,kind='link')=>`<button type="button" data-play="${action}" class="cn-${kind}">${label}</button>`;
const hands=`<div class="cn-hands">
 <div><svg aria-hidden="true" viewBox="0 0 48 48"><path d="M12 38 6 28Q4 24 9 21V15Q9 10 15 11Q17 5 23 9Q28 4 32 10Q39 8 39 15L39 27 33 38Z M15 11V19 M23 9V19 M32 10V20 M9 21Q22 17 27 22Q30 28 17 27L19 31"/></svg>Fist for no</div>
 <div><svg aria-hidden="true" viewBox="0 0 48 48"><path d="M18 41 5 25Q2 18 9 21L16 27 10 10Q10 5 15 8L22 22 19 5Q20 0 24 4L28 21 29 6Q32 2 34 7L33 23 38 13Q42 10 43 15L40 30 34 41Z"/></svg>Palm for yes</div>
</div>`;
const headings:Record<Screen,string>={
 write:'For the bowl',ready:'Book Club Night',card:'The bowl',hands:'Take a side',pass:'Read it back',
 menu:'Club night',cover:'Card covered',safe:'Just questions',error:'Let’s try again',closed:'The bowl is closed',
 unlock:'Your phone',returns:'Back to you',waiting:'One moment',saved:'Tucked away',withdrawn:'Taken out',moved:'A new bowl'
};
export function view(v:NightView){
 const day=v.date.toLocaleDateString('en-US',{weekday:'long'});
 const time=v.date.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).replace(':00','').toLowerCase();
 const when=day+' at '+time;
 const s=v.screen, pose=s==='card'?'gasp':s==='hands'?'point':s==='pass'?'laugh':'shh';
 const h=v.pair&&['write','card'].includes(s)?'Signed surprise':s==='pass'&&v.safe?'Pass a title':headings[s];
 const header=`<div class="cn-bar"><button data-play="back" aria-label="${s==='card'||s==='hands'||s==='pass'?'Pause and cover':'Back'}">${icon('back')}</button>
  <img src="${appAsset('img/wordmark-320.webp')}" alt="Bookish">
  <button data-play="menu" aria-label="Club night options"><svg viewBox="0 0 32 12" width="26" aria-hidden="true"><circle cx="5" cy="6" r="2"/><circle cx="16" cy="6" r="2"/><circle cx="27" cy="6" r="2"/></svg></button></div>
  ${s==='ready'?`<div class="cn-scene"><span>${when}</span></div><h1 tabindex="-1">${h}</h1><p class="cn-book">${esc(v.title)}</p>`:
  `<div class="cn-heading"><div><small>${s==='write'?day+' &nbsp; / &nbsp; '+esc(v.club):'Book Club Night'}</small><h1 tabindex="-1">${h}</h1></div>${bust(pose)}</div>`}`;
 const paper=(body:string,kind='')=>`<div class="cn-paper ${kind}">${body}</div>`;
 const quote=(body:string)=>`<p class="cn-quote${body.length>100?' cn-long':''}">${esc(body)}</p>`;
 const safe=btn('safe','Just questions','soft');
 const problem=v.problem?`<p role="alert">${esc(v.problem)}</p>`:'';
 let content='';
 switch(s){
  case 'write':
   content=paper(`<h2>${v.pair?'Save as '+esc(v.name):'Anonymous take'}</h2><strong>${esc(v.title)}</strong>
    <textarea aria-label="${v.pair?'Signed surprise':'Anonymous take'}" rows="4" maxlength="280" autocomplete="off" placeholder="What would you defend over dessert?">${esc(v.body)}</textarea>
    <p class="cn-rule">${v.pair?'You’d know who wrote it. Your name goes with this one. It opens when you’re together and both finished.':'We hide your name. Friends may recognize your words. They can read this even if you stay home.'}</p>
    ${problem}${btn('save',v.pair?'Save as '+esc(v.name):'Save for '+day,'green')}
    ${v.saved?btn('withdraw','Withdraw'):btn('back','Cancel')}`,'cn-write')+`<p class="cn-foot">Edit until ${when}</p>`;break;
  case 'ready':
   content=paper(`<h2>One phone on the table.</h2><strong>${v.pair?'Both here, finished, and ready?':'Three or more here, all OK with spoilers?'}</strong>
    <p>${v.pair?'Open your signed surprises together.':'Count original members still playing. Anyone can accept spoilers or step away. Pause and ask again if the room changes.'}</p>
    ${btn('draw',v.pair?'Yes, open a surprise':'Yes, draw a take','green')+safe}`,'cn-ready')+btn('back','Back to Meet');break;
  case 'card':
   content=paper(`<small>Read this aloud</small>${v.pair?`<strong>${esc(v.signature)}</strong>`:''}
    ${quote(v.body||'')}<strong>${v.pair?'Signed surprises or Bookish questions':'Cards from the club or Bookish'}</strong>`,'cn-stack')+
    `<p>Who wants to argue the other side?</p>`+btn('next','Draw another','pink')+btn('hands','Play Take a Side');break;
  case 'hands':
   content=paper('<small>On three, show your hand</small>'+quote(questions[v.question])+hands,'cn-stack')+
    '<p>Who almost went the other way?</p>'+btn('more','Next question','pink')+btn('pass','Pass the bookmark');break;
  case 'pass':
   content=paper(v.safe?quote(titles[v.question%titles.length]):
    v.body?`<div class="cn-by">${stitch}<h2>${esc(v.name)}<strong>Page ${esc(v.page)}</strong></h2></div>${quote(v.body)}<strong>Then and now</strong>`:
    quote(v.turn?memories[(v.turn-1)%memories.length]:'Tell us one moment you loved.'),'cn-mark')+
    `<h2>${v.safe?'Who gets it?':v.body?'Still feel that way?':'What stuck with you?'}</h2>
     <p>${v.safe?'Pass the phone. A title and a reason, with no spoilers.':v.body?'Pass the phone. Pick a bookmark, or tell us one moment you loved.':'Pass the phone. Share a memory, or pass.'}</p>`+
     (!v.safe&&v.body?btn('pass','Another bookmark'):'')+btn('around','Pass it on','pink')+btn('end','End club night');break;
  case 'menu':
   content=paper(btn('resume',v.writing?'Back to writing':'Back to play','green')+safe+(v.reporting?btn('report','Report privately and skip')+btn('block','Block future bowl cards and stop draws') :'')+(v.writing?'':btn('end','End club night')));break;
  case 'unlock':
   content=paper(`<h2>${v.setup?'Choose a private table PIN':'Unlock privately'}</h2>
    <p>${v.setup?'Keep the rest of Bookish private while you pass this phone. Choose six digits just for this device.':'Take the phone back before entering your six digits.'}</p>
    <input type="password" inputmode="numeric" autocomplete="off" maxlength="6" aria-label="Six-digit table PIN">
    ${problem}${btn('confirm',v.setup?'Set PIN':'Unlock','green')+btn('cancel','Cancel')+(v.setup?'':btn('forgot','Forgot PIN? Sign out and reset'))}`);break;
  case 'returns':
   content=paper(v.lines?.length?v.lines.map(quote).join('<hr>'):'<h2>No returned takes</h2><p>If the bowl stays closed, your words come back here.</p>')+btn('back','Back to Club','pink');break;
  case 'waiting':content=paper('<p role="status">Checking the table…</p>');break;
  default:{
   if(s==='error'&&(v.writing||v.bookmarkError)){
    content=paper('<h2>'+(v.writing?'Couldn’t confirm your take. Your edits are still here.':'Couldn’t load your bookmarks.')+'</h2>'+btn(v.writing?'resume':'pass','Retry','green')+safe);
    break;
   }
   const none=v.alone?'There’s no bowl yet.':v.hasBook?'There’s no bowl for you on this night.':'There’s no bowl yet.';
   const message={safe:v.early?none:'Leave the bowl closed. These questions are safe before you finish.',cover:'Take the phone back, then check who’s playing again.',error:'We couldn’t check the table. Your cards stay covered.',closed:'Writing has ended. You can still play without spoilers.',saved:'Only you can see your save until club night.',withdrawn:'Your spot is empty again.',moved:'Club night changed, so there’s a new bowl.'}[s];
   const saved=' Saved a take? Look in My returned takes.';
   const detail=s==='moved'?'Nothing carries over. Go back to Meet and open it again to write or play.'+saved:
    s!=='safe'||!v.early?'':v.alone?`Invite a friend${v.hasBook?'':' and pick a book'}. Once they join, set a new time, and you can both write.`:
    !v.hasBook?'Your club needs a book first. Once there’s one, '+(v.host?'set':'ask your host to set')+' a new time, and everyone in the club can write.':
    (v.host?'Pick':'Ask your host to pick')+' a new time, and everyone in the club can write.'+saved;
   content=paper('<h2>'+message+'</h2>'+(detail?`<p>${detail}</p>`:'')+problem+(s==='moved'?btn('back','Back to Meet','green'):s==='saved'||s==='withdrawn'?btn('back','Back to Club','green'):btn('resume',s==='cover'?'Resume privately':s==='closed'?'Go to the table':'Check again','green'))+safe);
  }
 }
 return `<div class="cn-page cn-${s}-page">${header}${content}${s==='card'||s==='waiting'||s==='hands'&&!v.safe?btn('safe','Just questions'):''}</div>`;
}
