import { esc } from './domain.ts';
import type { Book } from './domain.ts';
import { createBookSearch, manualBook } from './book-search.ts';
import { renderBookResults } from './book-picker-results.ts';
import { data, rememberBook, findBook, pickerBooks } from './data.ts';

export function bookPicker(name:string,multiple=false,selected=''):string{
 const options=pickerBooks(),current=findBook(selected);
 if(current&&!options.some(b=>b.id===selected))options.push(current);
 return `<section data-book-picker><label>Search by title or author<input ${name==='loved'?'id="book-search"':''} type="search" data-book-query placeholder="Search any book" autocomplete="off"></label><div data-book-results aria-live="polite"></div><details><summary>Can't find it? Add it by title</summary><label>Title<input data-book-title maxlength="500"></label><label>Author<input data-book-author maxlength="500"></label><button type="button" class="secondary" data-book-add>Add book</button><p data-book-error role="status"></p></details><label>${multiple?'Choose two to four books':'Book'}<select name="${esc(name)}" ${multiple?'multiple required size="6"':'required'}>${multiple?'':'<option value="">Choose a book</option>'}${options.map(b=>`<option value="${esc(b.id)}" ${b.id===selected?'selected':''}>${esc(b.t)} · ${esc(b.a)}</option>`).join('')}</select></label></section>`;
}
export function bindBookPickers(scope:HTMLElement,onChoose?:(book:Book,name:string)=>void){
 for(const picker of scope.querySelectorAll<HTMLElement>('[data-book-picker]')){
  if(picker.dataset.bound)continue;picker.dataset.bound='true';
  const input=picker.querySelector<HTMLInputElement>('[data-book-query]')!,results=picker.querySelector<HTMLElement>('[data-book-results]')!,select=picker.querySelector<HTMLSelectElement>('select')!,error=picker.querySelector<HTMLElement>('[data-book-error]')!;
  let hits:Book[]=[];
  // On a phone the keyboard can cover the first book or Try again. Move the box up only when that happens,
  // only while somebody is typing in it, and never after they scroll on their own.
  let typing=false;
  const stop=()=>{typing=false;};
  input.addEventListener('input',()=>{typing=true;globalThis.addEventListener?.('touchmove',stop,{once:true,passive:true});});
  input.addEventListener('blur',stop);
  const lift=()=>{
   const view=globalThis.visualViewport,first=results.querySelector('li,[data-book-retry]');
   if(!typing||!view||!first||!globalThis.matchMedia?.('(pointer:coarse)').matches||document.activeElement!==input)return;
   // With the keyboard up, iOS measures from the top of what's visible, so offsetTop stays out of it.
   // 60 leaves room for the bar iOS floats above its keyboard.
   if(first.getBoundingClientRect().bottom>view.height-60)input.closest('label')!.scrollIntoView({block:'start'});
  };
  const search=createBookSearch(()=>data.books,(books,state)=>{if(!picker.isConnected){search.cancel();return;}hits=books;renderBookResults(results,books,input.value,state);if(state!=='searching')lift();});
  const observer=new MutationObserver(()=>{if(!picker.isConnected){search.cancel();observer.disconnect();}});
  observer.observe(picker.ownerDocument.body,{childList:true,subtree:true});
  const choose=async(book:Book)=>{
   search.cancel();await rememberBook(book,select.name==='loved');
   let option=[...select.options].find(o=>o.value===book.id);
   if(!option){option=new Option(`${book.t} · ${book.a}`,book.id);select.add(option);}
   if(!select.multiple)select.value=book.id;else option.selected=true;
   input.value='';results.innerHTML='';error.textContent='';
   select.dispatchEvent(new Event('change',{bubbles:true}));
  };
  // The club form may still have a valid earlier book while its replacement is being found.
  if(select.form?.id==='room-book'&&select.name==='book'&&!select.multiple){
   const title=picker.querySelector<HTMLInputElement>('[data-book-title]')!;
   const author=picker.querySelector<HTMLInputElement>('[data-book-author]')!;
   const pending=()=>{
    const editing=[input,title,author].some(field=>field.value.trim()!=='');
    select.setCustomValidity(editing?'Choose a book or clear the search, title, and author fields to keep your last pick.':'');
   };
   for(const field of [input,title,author])field.addEventListener('input',pending);
   select.addEventListener('change',()=>{
    if(!select.value)return;
    search.cancel();hits=[];results.replaceChildren();error.textContent='';
    input.value=title.value=author.value='';pending();
   });
   select.form.addEventListener('reset',event=>queueMicrotask(()=>{
    if(event.defaultPrevented)return;
    search.cancel();hits=[];results.replaceChildren();error.textContent='';pending();
   }));
   pending();
  }
  input.addEventListener('input',()=>search.update(input.value));
  input.addEventListener('keydown',event=>{
   if(event.key!=='Enter'||event.isComposing||!input.value.trim())return;
   // Retry an incomplete search without submitting the host's previous choice.
   event.preventDefault();if(!event.repeat)search.update(input.value);
  });
  select.addEventListener('change',()=>{const book=findBook(select.value);if(book)onChoose?.(book,select.name);});
  picker.addEventListener('click',event=>{
   const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button');if(!button)return;
   if(button.dataset.bookHit!==undefined){const book=hits[Number(button.dataset.bookHit)];if(book)void choose(book);}
   if(button.hasAttribute('data-book-retry'))search.retry(input.value);
   if(button.hasAttribute('data-book-add')){
    try{const book=manualBook(picker.querySelector<HTMLInputElement>('[data-book-title]')!.value,picker.querySelector<HTMLInputElement>('[data-book-author]')!.value);void choose(book);}
    catch(e){error.textContent=(e as Error).message;}
   }
  });
 }
}
