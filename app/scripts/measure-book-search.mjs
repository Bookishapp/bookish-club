// Run with npm run measure:book-search. Uses an isolated normal Chrome instance.
// Search APIs are live. Directory calls are isolated, and covers are held to
// prove that a pending image cannot delay the first painted text row.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview, createServer } from 'vite';

if(process.argv.includes('--dom')){
 // Non-browser fallback. These are DOM-ready timings, never paint timings.
 const {JSDOM}=await import('jsdom');
 const {readFile}=await import('node:fs/promises');
 const {createBookSearch}=await import('../src/book-search.ts');
 const {renderBookResults}=await import('../src/book-picker-results.ts');
 const {validateFeed}=await import('../src/domain.ts');
 const books=validateFeed('books',JSON.parse(await readFile(new URL('../public/data/books.json',import.meta.url),'utf8')));
 for(const query of ['east of eden','the great gatsby','fourth wing']){
  const dom=new JSDOM('<input><div id="results"></div>'),input=dom.window.document.querySelector('input'),container=dom.window.document.querySelector('#results');
  const providers=[];let resolveFirst;const first=new Promise(resolve=>{resolveFirst=resolve;});let ready=false;
  const request=async(url,signal)=>{
   const started=performance.now(),record={provider:url.includes('openlibrary')?'Open Library':'Google Books'};providers.push(record);
   try{const r=await fetch(url,{signal});record.status=r.status;if(!r.ok)throw Error('search');return await r.json();}catch(e){record.status??=e.name;throw e;}finally{record.ms=Math.round(performance.now()-started);}
  };
  let started;
  const search=createBookSearch(()=>books,found=>{
   renderBookResults(container,found,input.value);
   const row=container.querySelector('button');if(!row||ready)return;ready=true;resolveFirst({firstRowReadyMs:Math.round(performance.now()-started),firstTitle:row.querySelector('strong').textContent,firstAuthor:row.querySelector('small').textContent});
  },request);
  input.addEventListener('input',()=>search.update(input.value));
  started=performance.now();input.value=query;input.dispatchEvent(new dom.window.Event('input'));
  let timeout;const result=await Promise.race([first,new Promise(resolve=>{timeout=setTimeout(()=>resolve({firstRowReadyMs:null}),6500);})]);clearTimeout(timeout);
  const deadline=performance.now()+5500;while((providers.length<2||providers.some(p=>p.ms===undefined))&&performance.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));
  console.log(JSON.stringify({query,...result,providers,measurement:'DOM-ready only, no browser paint'}));search.cancel();dom.window.close();
 }
 process.exit(0);
}

if(process.argv.includes('--serve')){
 const dev=await createServer({server:{host:'127.0.0.1',port:4322,strictPort:true}});
 dev.middlewares.use('/search-timing',(_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1"><title>Bookish search timing</title></head><body><script type=module src="/scripts/book-search-measurement.ts"></script></body></html>');});
 await dev.listen();console.log('Open http://127.0.0.1:4322/search-timing in Google Chrome, and choose Measure three searches.');
 await new Promise(()=>{});
}


const server=await preview({preview:{host:'127.0.0.1',port:0,strictPort:true}});
let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:true});
 const base=`http://127.0.0.1:${server.httpServer.address().port}`;
 const measurements=[];
 for(const query of ['east of eden','the great gatsby','fourth wing']){
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('**/functions/v1/bookish-*',route=>route.fulfill({json:route.request().url().includes('bookish-directory')?{clubs:[]}:{national:[],city:[],state:[],next:[]}}));
  // Keep every cover pending until the page closes. Search text must still paint.
  await page.route(/(?:covers\.openlibrary\.org|books\.google\.com\/books\/content|\/covers\/|\/v3\/cover-)/,()=>new Promise(()=>{}));
  await page.addInitScript(()=>{
   window.searchRequests=[];
   const original=window.fetch;
   window.fetch=async(...args)=>{
    const url=String(args[0]);
    if(!url.includes('openlibrary.org/search.json')&&!url.includes('googleapis.com/books/v1/volumes'))return original(...args);
    const record={provider:url.includes('openlibrary')?'Open Library':'Google Books',started:performance.now()};window.searchRequests.push(record);
    try{const response=await original(...args);record.status=response.status;return response;}catch(e){record.status=e.name;throw e;}finally{record.ms=Math.round(performance.now()-record.started);}
   };
  });
  await page.goto(base);
  await page.locator('#welcome-find').click();
  await page.locator('[data-tab=read]').click();
  const first=await page.evaluate(query=>new Promise(resolve=>{
   const input=document.querySelector('#book-search'),container=document.querySelector('[data-book-results]');
   const started=performance.now();
   let scheduled=false;
   const observer=new MutationObserver(check);
   const timeout=setTimeout(()=>{observer.disconnect();resolve({ms:null,title:null,author:null});},6500);
   function check(){
    const row=container.querySelector('button');if(!row||scheduled)return;scheduled=true;
    // Two frames include an opportunity for the browser to paint the row.
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
     clearTimeout(timeout);observer.disconnect();resolve({ms:Math.round(performance.now()-started),title:row.querySelector('strong').textContent,author:row.querySelector('small').textContent});
    }));
   }
   observer.observe(container,{childList:true,subtree:true});
   input.value=query;input.dispatchEvent(new Event('input',{bubbles:true}));check();
  }),query);
  await page.waitForFunction(()=>window.searchRequests.length===2&&window.searchRequests.every(r=>r.ms!==undefined),{},{timeout:6500}).catch(()=>{});
  const providers=await page.evaluate(()=>window.searchRequests.map(({provider,status,ms})=>({provider,status,ms})));
  const cached=first.ms===null?null:await page.evaluate(query=>new Promise(resolve=>{
   const input=document.querySelector('#book-search');input.value='';input.dispatchEvent(new Event('input',{bubbles:true}));const start=performance.now();input.value=query;input.dispatchEvent(new Event('input',{bubbles:true}));requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(Math.round(performance.now()-start))));
  }),query);
  const result={query,firstPaintMs:first.ms,firstTitle:first.title,firstAuthor:first.author,cachedPaintMs:cached,providers};
  measurements.push(result);console.log(JSON.stringify(result));
  if(query==='east of eden'&&first.title)assert.match(first.author,/John Steinbeck/i);
  await page.close();
 }
 console.log(JSON.stringify({targetMs:1000,allUnderTarget:measurements.every(m=>m.firstPaintMs!==null&&m.firstPaintMs<1000),covers:'held pending',network:'live APIs, cold in-memory query cache'}));
 if(measurements.some(m=>m.firstPaintMs===null))process.exitCode=1;
}finally{
 await browser?.close();
 await new Promise(resolve=>server.httpServer.close(resolve));
}
