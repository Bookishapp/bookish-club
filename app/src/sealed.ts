import { esc } from './domain.ts';
import { icon } from './design.ts';
import { appAsset } from './paths.ts';
// Where a sealed bookmark stands for this reader. The server never sends its words or its page here,
// so nothing on these screens can give either one away.
export interface Sealed {id:string;state:'opening'|'sealed'|'open'|'gone'|'outside'|'blocked'|'hidden'|'past'|'offline';club_id?:string;from?:string;mine?:boolean;opens?:'page'|'finish'}
// The same letter Messages shows: who left it, and that it's sealed.
export const letter=(from='',line='Sealed for you')=>`<div class="sealed-letter"><img src="${appAsset('img/rose-letter.webp')}" width="960" height="640" alt=""><p>${from?`<small>From ${esc(from)}</small>`:''}<strong>${line}</strong></p></div>`;
// The writer knows if it waits for the last page. They can't know which edition each friend has, so
// otherwise this promises no page.
export function sealedCardView(from:string,ios:boolean,finish=false){
 const link=(style:string,words:string)=>`<button id="send-message-card" class="${style}">${icon('share')} ${words}</button>`;
 return `<div class="sealed-page"><h2>Here’s what friends see.</h2>${letter(from)}
 <p>Your words stay in Bookish. Your bookmark opens for each friend in your club ${finish?'when they finish the book':'once they’re far enough along in the book'}.</p>
 ${ios?'<button id="send-imessage-card" class="bookmark-action">Send in Messages</button>'+link('sealed-link','Share a link instead'):link('bookmark-action','Share a sealed link')}</div>`;
}
export function sealedView(s:Sealed,place:{page?:number;home:boolean;club?:string;email?:string}){
 const from=s.from||'';
 const club=(words:string)=>place.home?`<button data-room-tab="tea" class="bookmark-action">${words}</button>`:
  place.club?`<button data-home="${esc(place.club)}" class="bookmark-action">${words}</button>`:'<button id="community-close" class="bookmark-action">Back to Bookish</button>';
 const later=place.home?'<button id="back-club-home" class="sealed-link">Keep reading</button>':'';
 const wait=s.opens==='finish'?'Page numbers differ between editions, so it opens when you finish the book.':
  s.mine?'It opens when you log the page you left it on.':place.page?'It opens when you reach their page.':
  // No page yet means no edition yet either.
  'It opens once you’re far enough along in the book.';
 const [title,words,actions]=({
  opening:['Finding your bookmark.','One moment.',''],
  sealed:[s.mine?'Your own bookmark is sealed, too.':`${esc(from)} left you a bookmark.`,`${wait} ${place.page?`You’re on page ${place.page}.`:'Log your page as you read.'}`,`<button id="log-page" class="bookmark-action">Log my page</button>${later}`],
  open:['','',''],
  gone:['This bookmark isn’t here.','It may have been taken back, or the link may be missing a piece. You can ask the friend who sent it.',club('See my club’s bookmarks')],
  outside:['This one’s from a club you’re not in.','Ask the friend who sent it for their club’s invite code. Once you’re in, we’ll bring you right back to it.',`<button id="redeem-invite" class="bookmark-action">I have an invite code</button>${place.email?`<p class="sealed-note">You’re signed in as ${esc(place.email)}. If you joined with a different email, sign out and use that one.</p>`:''}`],
  blocked:['This one stays closed.','You blocked the reader who left it. If you’ve changed your mind, <a href="mailto:hello@meetbookish.com">write to Bookish</a>, and we’ll help.',club('See my club’s bookmarks')],
  hidden:['You put this one away.','You hid or reported this bookmark, so it stays closed for you.',club('See my club’s bookmarks')],
  past:['Your club has turned the page.','This bookmark is from a read your club has finished, so it’s closed for everyone now.',club('See what’s new')],
  offline:['We couldn’t open it yet.','Check your connection, then try again. We’ll pick up right here.','<button id="retry-sealed" class="bookmark-action">Try again</button>'],
 } as Record<Sealed['state'],string[]>)[s.state];
 return `<div class="sealed-page"${s.state==='opening'?' aria-busy="true"':''}>${letter(s.mine?'':from,s.state==='sealed'||s.state==='opening'||s.state==='offline'?'Sealed for you':'Sealed')}<h1 id="detail-title" tabindex="-1">${title}</h1><p>${words}</p>${actions}</div>`;
}
