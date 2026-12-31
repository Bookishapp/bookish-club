import { esc } from './domain.ts';
import { icon, spot, art, bust } from './design.ts';
import { bookCover } from './book-cover.ts';
import { canSign, signed, takeCard } from './tea.ts';
import type { Take, Reading, ClubNotification } from './tea.ts';
export function teaView(book:any,takes:Take[],error:string,more:boolean,r:Reading|null,name:string,left:{id:string;finish:boolean}|null=null){
 takes=takes.filter(signed);
 const waiting=!r?.my_finished&&(!r?.my_page||r.different_edition);
 const empty=waiting?(r?.different_edition?'Different edition? Bookmarks open when you log Finished.':'Log your page to open bookmarks as you read.'):
  'What would you underline? Leave a thought for the next friend who gets here.';
 return `<div class="bookmark-room">
  <div class="bookmark-book">${bookCover(book.id,book.title,'',book)}
   <div><h1 id="detail-title" tabindex="-1">${esc(book.title)}</h1>
   <button id="log-page">${r?.my_finished?'Finished':r?.my_page?'My page · '+r.my_page:'Log my page'}</button></div>
  </div>
  <div class="bookmark-greeting"><h2>${error?'Lost our place.':takes.length?'Look who’s here.':'Your bookmarks'}</h2>${bust('peek')}</div>
  ${left&&!error?`<div class="bookmark-quiet" role="status">Your bookmark is saved. It opens here when you ${left.finish||r?.different_edition?'finish the book':'reach its page'}.<button class="bookmark-send" data-seal="${esc(left.id)}">${icon('lock')} Send sealed</button></div>`:''}
  <div class="tea-feed">${error?`<div class="bookmark-quiet" role="alert">${esc(error)}<button class="bookmark-action" id="refresh-tea">Try again</button></div>`:
    takes.slice(0,1).map(t=>takeCard(t,name)).join('')||`<div class="bookmark-quiet" role="status">${waiting?icon('lock'):icon('saved')} ${empty}</div>`}</div>
  <button id="new-take" class="bookmark-action">Leave my bookmark ${icon('plus')}</button>
  ${error?'':takes.slice(1).map(t=>takeCard(t,name)).join('')}
  ${more&&!error?'<button id="more-tea" class="secondary">More bookmarks</button>':''}
 </div>`;
}
// Bookmarks stay in club order, independent of page and completion.
const ribbons=['#ffabc9','#dcebe1','#fffdff','#fce4ef'];
function bookmark(index:number,self:boolean){
 const color=self?'#ffabc9':ribbons[index%ribbons.length];
 const flowers=[
  '<path d="M12 20Q10 13 13 7M12 16Q4 15 5 10Q10 9 12 16M12 18Q14 11 20 12Q20 17 12 18"/><path d="M8 3L12 6L16 2Q19 10 12 10Q7 10 8 3Z"/>',
  '<path d="M14 2A9 9 0 1 0 21 16A10 10 0 0 1 14 2Z"/><path d="M18 3L19 6L22 7L19 8L18 11L17 8L14 7L17 6Z"/>',
  '<path d="M12 20C-8 9 7 0 12 8C17 0 32 9 12 20Z"/>',
  '<path d="M12 1Q13 11 22 12Q13 13 12 23Q11 13 2 12Q11 11 12 1Z"/><circle cx="19" cy="5" r="1.6"/><circle cx="5" cy="19" r="1.6"/>',
  '<path d="M3 7Q9 4 12 9Q15 4 21 7V19Q15 16 12 21Q9 16 3 19Z"/><path stroke="white" d="M12 10V19"/>',
  '<path d="M11 6Q5 -1 4 7Q-2 11 6 13Q1 22 10 18Q14 26 16 17Q25 19 19 12Q26 4 17 6Q15 -2 11 6Z"/><circle cx="12" cy="12" r="3" fill="white"/>'
 ];
 return `<svg class="club-ribbon" viewBox="0 0 30 46" aria-hidden="true"><path d="M1 1H29V45L15 37L1 45Z" fill="${color}"/><path d="M4 2V39L15 33L26 39V2" stroke="#51283a" stroke-opacity=".52" stroke-dasharray="2 1.5" fill="none"/><g transform="translate(5 7) scale(.83)" fill="#442138">${flowers[index%flowers.length]}</g></svg>`;
}
function sharedPlaces(r:Reading|null,user:string,error:string){
 if(error)return `<p>${esc(error)}</p><button id="refresh-reading" class="secondary">Try again</button>`;
 if(!r?.members.length)return '<p class="shelf-empty">When friends share their pages, their bookmarks will appear here.</p>';
 return `<ul class="club-places">${r.members.map((m,i)=>{
  const self=m.user_id===user;
  return `<li class="${self?'my-place':''}">${bookmark(i,self)}<div><strong>${self?'You':esc(m.display_name||'Reader')}</strong><small>${m.finished?'Finished':'Page '+esc(String(m.page))}</small></div></li>`;
 }).join('')}</ul>`;
}
export function readingView(book:any,r:Reading|null,error:string,user:string){

 return `<section class="reading-book room-book"><div class="current-book">${bookCover(book.id,book.title,'',book)}<div><h2>${esc(book.title)}</h2><p>${esc((book.authors||[]).join(', '))}${book.pages?', '+book.pages+' pages':''}</p><div class="my-progress"><span>${[r?.my_finished?'You finished this one.':r?.my_did_not_finish?'You set this one down.':'',r?.meeting_mark!=null?'Club night · Page '+r.meeting_mark:''].filter(Boolean).join(' ')||'Your bookmark, your pace.'}</span></div></div></div>${art('b-point','reading-art')}<section class="shared-shelf" aria-label="Reading together">
 <h3>Reading together</h3>
 ${sharedPlaces(r,user,error)}
 <p class="shelf-note">${icon('lock')} Bookmarks stay sealed until you reach their page.</p>
 </section><button id="log-page" class="primary reading-log-button">${icon('pen')} Log my page</button><div class="sharing-row reading-sharing-control"><span><strong>Share my page with the club</strong><small>${r?.sharing?'Your club can see your logged page.':'Your log is private. Posts show the page you choose.'}</small></span><button id="share-reading" role="switch" aria-checked="${!!r?.sharing}" aria-label="Share my page with the club" ${!r?'disabled':''}></button></div></section>`;
}
export function composerView(book:any,r:Reading|null,parent:Take|null,name:string){
 if(!canSign(name))return `<div class="bookmark-compose">
  <h1 id="detail-title" tabindex="-1">Choose your name</h1>
  <p>Friends see your name on bookmarks and replies.</p>
  <button id="edit-profile" class="bookmark-action">Edit my name</button>
  <button id="cancel-take" class="text-button">Cancel</button>
 </div>`;
 const page=r?.my_page||parent?.page||1;
 return `<div class="bookmark-compose">
  <h1 id="detail-title" tabindex="-1">${parent?'Reply to '+esc(parent.signed_name):'Leave my bookmark'}</h1>
  <p>${esc(book.title)}</p>
  <form id="room-take">
   <div class="bookmark-paper">
    <label>Page <input name="page" type="number" inputmode="numeric" min="1" max="${book.pages||100000}" step="1" value="${page}" required></label>
    <label>${parent?'Your reply':'Your thought'}<textarea name="body" maxlength="280" required rows="4" placeholder="I need to talk about…" aria-describedby="bookmark-help"></textarea></label>
    <small><span id="take-count">0</span>/280</small>
    <p id="bookmark-help">Friends can read this when they reach ${parent?'both this page and the pages you’re replying to':'this page'}. Your post shows the page you choose, even if your reading log is private.</p>
    <label class="check"><input name="different" type="checkbox" ${r?.different_edition?'checked disabled':''}><span>Different edition? Wait until friends finish.</span></label>
    <button type="submit" class="bookmark-action">${parent?'Reply':'Post'} as ${esc(name)}</button>
    <p class="form-message" role="alert"></p>
   </div>
   <button type="button" id="cancel-take" class="text-button">Cancel</button>
  </form>
 </div>`;
}
export function logView(book:any,r:Reading|null){return `<div class="reading-log-sheet"><div class="sheet-handle"></div>${art('b-point','log-art')}<h1 id="detail-title" tabindex="-1">What page are you on?</h1><p class="log-book">${esc(book.title)}${book.pages?', '+book.pages+' pages':''}</p><form id="room-reading"><div class="page-stepper"><button type="button" data-page-step="-1" aria-label="Previous page">−</button><label><span class="sr-only">Your page</span><input name="page" type="number" inputmode="numeric" min="0" ${book.pages?'max="'+book.pages+'"':''} step="1" value="${r?.my_page||0}" required><small>Your bookmark</small></label><button type="button" data-page-step="1" aria-label="Next page">+</button></div><div class="page-jumps">${[10,25,50].map(n=>`<button type="button" data-page-step="${n}">+${n}</button>`).join('')}</div><p class="page-kind-note">Bookmarks open when you reach their page.<br>Your reading log stays private unless you share it.</p><div class="reading-status-choices"><label class="check"><input type="checkbox" name="finished" ${r?.my_finished?'checked':''}><span>I finished it</span></label><label class="check"><input type="checkbox" name="dnf" ${r?.my_did_not_finish?'checked':''}><span>I’m DNF-ing this one</span></label><label class="check"><input type="checkbox" name="different" ${r?.different_edition?'checked':''}><span>Different edition. Open bookmarks only when I finish.</span></label></div><button type="submit" class="primary">Save p. ${r?.my_page||0}</button><p class="form-message" role="status" aria-live="polite"></p></form><button id="back-club-home" class="text-button log-cancel">Cancel</button></div>`;}
const notificationCopy={vote_opened:['books','Book vote is open','Your club is picking its next read.'],meeting_reminder:['calendar','Club night is coming up','Check the date, RSVP, and bring list inside your club.'],join_request:['envelope','A reader asked to join','Your hosts can welcome them in.']};
export function notificationsView(rows:ClubNotification[],more:boolean){rows=rows.filter(n=>n.kind!=='new_take');if(!rows.length)return `<div class="notifications-empty">${art('b-sleepy','')}<p class="eyebrow">Notifications</p><h2>All quiet on the shelf.</h2><p>When there’s a vote or a club night coming up, it shows up here.</p><button id="back-club-home" class="primary">Back to my club</button></div>`;return `<div class="notification-list">${rows.map(n=>{if(n.kind==='new_take')return '';const copy=notificationCopy[n.kind];return `<button class="notification-row ${n.read_at?'':'unread'}" data-notification="${esc(n.id)}"><span class="notification-art">${spot(copy[0],32)}</span><span><strong>${copy[1]}</strong><small>${copy[2]}</small><time datetime="${esc(n.created_at)}">${esc(new Date(n.created_at).toLocaleDateString([],{month:'short',day:'numeric'}))}</time></span>${n.read_at?'':'<i aria-label="Unread"></i>'}</button>`;}).join('')}</div>${more?'<button id="more-notifications" class="secondary">More updates</button>':''}<p class="notification-privacy">Takes never show in a lock screen preview.</p>${art('sleepy','notification-lunair')}`;}
