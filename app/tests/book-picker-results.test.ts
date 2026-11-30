import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { renderBookResults } from '../src/book-picker-results.ts';
import type { Book } from '../src/domain.ts';
const book:Book={id:'OL23166W',t:'East of Eden',a:'John Steinbeck',p:null,ol:'OL23166W',c:123,m:[],year:1952,style:{cb:'#123456'}};

test('text, year, and a colored cover slot appear while a cover is pending or fails',()=>{
 const dom=new JSDOM('<div id="results"></div>'),root=dom.window.document.querySelector<HTMLElement>('#results')!;
 renderBookResults(root,[book],'e');
 assert.match(root.textContent!,/East of Eden/);assert.match(root.textContent!,/John Steinbeck · 1952/);
 const cover=root.querySelector<HTMLElement>('.search-book-cover')!,image=cover.querySelector('img')!;
 assert.equal(cover.style.getPropertyValue('--book-color'),'#123456');assert.equal(image.getAttribute('loading'),'lazy');assert.equal(image.getAttribute('decoding'),'async');assert.ok(!image.classList.contains('is-loaded'));
 image.dispatchEvent(new dom.window.Event('error'));assert.equal(cover.querySelector('img'),null);assert.match(root.textContent!,/John Steinbeck · 1952/);dom.window.close();
});

test('the second response appends rows without replacing focused buttons, loaded covers, or scroll position',()=>{
 const dom=new JSDOM('<div id="results"></div>',{pretendToBeVisual:true}),root=dom.window.document.querySelector<HTMLElement>('#results')!;
 renderBookResults(root,[book],'eden');const first=root.querySelector('button')!,list=root.querySelector('ul')!,image=first.querySelector('img')!;
 first.focus();list.scrollTop=87;image.dispatchEvent(new dom.window.Event('load'));assert.ok(image.classList.contains('is-loaded'));
 renderBookResults(root,[book,{...book,id:'OL2W',t:'Another Story',c:null}],'eden');
 assert.equal(root.querySelector('button'),first);assert.equal(dom.window.document.activeElement,first);assert.equal(list.scrollTop,87);assert.equal(first.querySelector('img'),image);assert.equal(root.querySelectorAll('button').length,2);
 renderBookResults(root,[],'unmatched');assert.equal(root.querySelector('button'),null);renderBookResults(root,[],'');assert.equal(root.textContent,'');dom.window.close();
});
