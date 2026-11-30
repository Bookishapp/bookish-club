// Development-only browser harness. Imports the real picker and bundled data.
import '../src/styles.css';
import '../src/compositions.css';
import '../src/v3.css';
import { bookPicker, bindBookPickers } from '../src/book-picker.ts';
import { data } from '../src/data.ts';
import { validateFeed } from '../src/domain.ts';

data.books=validateFeed('books',await (await fetch('/data/books.json')).json());
document.body.innerHTML='<main class="app-shell"><h1>Book search timing</h1><p>Live APIs, cold query cache, and two animation frames after the first row arrives.</p><button id="start" class="primary">Measure three searches</button><div id="picker"></div><pre id="measurements" style="white-space:pre-wrap"></pre></main>';
const original=window.fetch;
let network:{provider:string;status:number|string;ms:number}[]=[];
window.fetch=async(...args)=>{
 const url=String(args[0]);if(!url.includes('openlibrary.org/search.json')&&!url.includes('googleapis.com/books/v1/volumes'))return original(...args);
 const start=performance.now(),provider=url.includes('openlibrary')?'Open Library':'Google Books';
 try{const r=await original(...args);network.push({provider,status:r.status,ms:Math.round(performance.now()-start)});return r;}catch(e){network.push({provider,status:(e as Error).name,ms:Math.round(performance.now()-start)});throw e;}
};
const frame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
document.querySelector<HTMLButtonElement>('#start')!.onclick=async event=>{
 (event.target as HTMLButtonElement).disabled=true;
 const output=document.querySelector('#measurements')!,results=[];
 for(const query of ['east of eden','the great gatsby','fourth wing']){
  network=[];
  const host=document.querySelector<HTMLElement>('#picker')!;host.innerHTML=bookPicker('measure');bindBookPickers(host);
  const input=host.querySelector<HTMLInputElement>('[data-book-query]')!,container=host.querySelector<HTMLElement>('[data-book-results]')!;
  const started=performance.now();
  const first=await new Promise<{ms:number|null;title:string|null;author:string|null}>(resolve=>{
   let scheduled=false;
   const observer=new MutationObserver(check),timeout=setTimeout(()=>{observer.disconnect();resolve({ms:null,title:null,author:null});},6500);
   function check(){
    const row=container.querySelector('button');if(!row||scheduled)return;scheduled=true;
    void frame().then(()=>{clearTimeout(timeout);observer.disconnect();resolve({ms:Math.round(performance.now()-started),title:row.querySelector('strong')!.textContent,author:row.querySelector('small')!.textContent});});
   }
   observer.observe(container,{childList:true,subtree:true});input.value=query;input.dispatchEvent(new Event('input',{bubbles:true}));check();
  });
  // Let both requests settle before checking the in-memory query cache.
  const deadline=performance.now()+5500;while(network.length<2&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,25));
  input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));const cachedStart=performance.now();input.value=query;input.dispatchEvent(new Event('input',{bubbles:true}));await frame();
  results.push({query,firstPaintMs:first.ms,firstTitle:first.title,firstAuthor:first.author,cachedPaintMs:container.querySelector('button')?Math.round(performance.now()-cachedStart):null,providers:[...network]});
  output.textContent=JSON.stringify(results,null,2);
 }
 output.setAttribute('data-complete','true');
};
