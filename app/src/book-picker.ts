import { esc } from './domain.ts';
import type { Book } from './domain.ts';
import { createBookSearch, manualBook } from './book-search.ts';
import type { BookRequest } from './book-search.ts';
import { data, rememberBook } from './data.ts';
import { isNative, remoteJSON } from './native.ts';

export function bookPicker(name:string,multiple=false,selected=''):string{
 return `<section data-book-picker><label>Search by title or author<input ${name==='loved'?'id="book-search"':''} type="search" data-book-query placeholder="Search any book" autocomplete="off"></label><div data-book-results aria-live="polite"></div><details><summary>Can't find it? Add it by title</summary><label>Title<input data-book-title maxlength="500"></label><label>Author<input data-book-author maxlength="500"></label><button type="button" class="secondary" data-book-add>Add book</button><p data-book-error role="status"></p></details><label>${multiple?'Choose two to four books':'Book'}<select name="${esc(name)}" ${multiple?'multiple required size="6"':'required'}>${multiple?'':'<option value="">Choose a book</option>'}${data.books.map(b=>`<option value="${esc(b.id)}" ${b.id===selected?'selected':''}>${esc(b.t)} · ${esc(b.a)}</option>`).join('')}</select></label></section>`;
}
const nativeRequest:BookRequest=async(url)=>{const r=await remoteJSON(url);if(!r.ok)throw Error('search');return r.data;};
export function bindBookPickers(scope:HTMLElement,onChoose?:(book:Book,name:string)=>void){
 for(const picker of scope.querySelectorAll<HTMLElement>('[data-book-picker]')){
  if(picker.dataset.bound)continue;picker.dataset.bound='true';
  const input=picker.querySelector<HTMLInputElement>('[data-book-query]')!,results=picker.querySelector<HTMLElement>('[data-book-results]')!,select=picker.querySelector<HTMLSelectElement>('select')!,error=picker.querySelector<HTMLElement>('[data-book-error]')!;
  let hits:Book[]=[];
  const search=createBookSearch(()=>data.books,books=>{if(!picker.isConnected)return;hits=books;results.innerHTML=input.value.trim().length<2?'':`<ul class="search-hits">${books.map((b,i)=>`<li><button type="button" data-book-hit="${i}">${esc(b.t)}<small>${esc(b.a)}</small></button></li>`).join('')||'<li>No matches yet. Try a title, an author, or add your book below.</li>'}</ul>`;},isNative?nativeRequest:undefined);
  const choose=async(book:Book)=>{
   search.cancel();await rememberBook(book);
   let option=[...select.options].find(o=>o.value===book.id);
   if(!option){option=new Option(`${book.t} · ${book.a}`,book.id);select.add(option);}
   if(!select.multiple)select.value=book.id;else option.selected=true;
   input.value='';results.innerHTML='';error.textContent='';
   select.dispatchEvent(new Event('change',{bubbles:true}));
  };
  input.addEventListener('input',()=>search.update(input.value));
  select.addEventListener('change',()=>{const book=data.books.find(b=>b.id===select.value);if(book)onChoose?.(book,select.name);});
  picker.addEventListener('click',event=>{
   const button=(event.target as HTMLElement).closest<HTMLButtonElement>('button');if(!button)return;
   if(button.dataset.bookHit!==undefined){const book=hits[Number(button.dataset.bookHit)];if(book)void choose(book);}
   if(button.hasAttribute('data-book-add')){
    try{const book=manualBook(picker.querySelector<HTMLInputElement>('[data-book-title]')!.value,picker.querySelector<HTMLInputElement>('[data-book-author]')!.value);void choose(book);}
    catch(e){error.textContent=(e as Error).message;}
   }
  });
 }
}
