import { esc } from './domain.ts';
import type { Book } from './domain.ts';
import { bookCover } from './book-cover.ts';

export function renderBookResults(container:HTMLElement,books:Book[],query:string){
 const key=query.trim().toLowerCase();
 if(container.dataset.query!==key){container.replaceChildren();container.dataset.query=key;}
 if(!key)return;
 let list=container.querySelector<HTMLUListElement>('ul');
 if(!books.length){if(!list)container.textContent='No matches yet. Try a title, an author, or add your book below.';return;}
 if(!list){container.replaceChildren();list=container.ownerDocument.createElement('ul');list.className='search-hits';container.append(list);}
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
