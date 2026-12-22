import { esc } from './domain.ts';
import type { Book } from './domain.ts';
import { bookCover } from './book-cover.ts';
import type { SearchState } from './book-search.ts';

// The results container is the live region, so text only changes when the message does.
function renderStatus(container:HTMLElement,hasRows:boolean,state:SearchState){
 const document=container.ownerDocument;
 let status=container.querySelector<HTMLElement>('[data-book-status]'),button=container.querySelector<HTMLButtonElement>('[data-book-retry]');
 const text=state==='failed'?(hasRows?"Search isn't answering right now.":"Search isn't answering right now. Try again, or add your book below."):
  state==='searching'?(hasRows&&!button?'':'Searching for your book...'):
  hasRows?'':'No matches yet. Try a title, an author, or add your book below.';
 // A pressed Try again stays in place while its search runs, so the keyboard keeps its position.
 const retry=state==='failed'||state==='searching'&&!!button;
 if(button&&!retry){
  if(document.activeElement===button){container.tabIndex=-1;container.focus({preventScroll:true});}
  button.remove();button=null;
 }
 if(!text){status?.remove();return;}
 if(!status){
  status=document.createElement('div');status.dataset.bookStatus='';status.append(document.createElement('div'));
 }
 const message=status.querySelector('div')!;if(message.textContent!==text)message.textContent=text;
 if(retry&&!button){
  button=document.createElement('button');button.type='button';button.className='light-button';button.dataset.bookRetry='';button.textContent='Try again';
  status.append(button);
 }
 if(state==='searching')button?.setAttribute('aria-disabled','true');else button?.removeAttribute('aria-disabled');
 if(!status.parentNode)container.append(status);
}

export function renderBookResults(container:HTMLElement,books:Book[],query:string,state:SearchState='done'){
 const key=query.trim().toLowerCase();
 if(container.dataset.query!==key){
  // Keep the message element between keystrokes, so it is announced once.
  container.querySelector('ul')?.remove();container.querySelector('[data-book-retry]')?.remove();container.dataset.query=key;
 }
 // Live search starts at two characters, so one character with no catalog match says nothing.
 if(!key||key.length<2&&!books.length){container.replaceChildren();return;}
 let list=container.querySelector<HTMLUListElement>('ul');
 if(books.length&&!list){list=container.ownerDocument.createElement('ul');list.className='search-hits';container.prepend(list);}
 renderStatus(container,!!list,state);
 if(!list)return;
 // Provider results are append-only for this query, preserving focus and scroll.
 for(let i=list.children.length;i<books.length;i++){
  const b=books[i],row=container.ownerDocument.createElement('li');
  row.innerHTML=`<button type="button" data-book-hit="${i}">${bookCover(b.id,b.t,'search-book-cover',undefined,b)}<span class="search-book-copy"><strong>${esc(b.t)}</strong><small>${esc(b.a)}${b.year?` · ${b.year}`:''}</small></span></button>`;
  row.querySelector('.search-book-cover')?.setAttribute('aria-hidden','true');
  for(const image of row.querySelectorAll('img')){
   image.setAttribute('decoding','async');
   image.addEventListener('load',()=>image.classList.add('is-loaded'),{once:true});
   image.addEventListener('error',()=>image.remove(),{once:true});
   if(image.complete&&image.naturalWidth)image.classList.add('is-loaded');
  }
  list.append(row);
 }
}
