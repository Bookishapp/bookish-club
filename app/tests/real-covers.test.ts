import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {bookCover,classicBooks} from '../src/book-cover.ts';

test('every catalog title and classic has a real identification thumbnail',()=>{
 const catalog=JSON.parse(readFileSync(new URL('../public/data/books.json',import.meta.url),'utf8'));
 for(const id of new Set<string>([...catalog.map((b:{id:string})=>b.id),...Object.keys(classicBooks)])){
  const html=bookCover(id);
  assert.match(html,/class="cover-fallback"/,id);
  const src=html.match(/<img src="([^"]+)"/)?.[1];
  assert.ok(src,id);
  if(src.startsWith('/covers/'))assert.ok(existsSync(new URL('../public'+src,import.meta.url)),id);
  else assert.match(src,/^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-M\.jpg\?default=false$/,id);
 }
});
test('club books honor a verified cover and never guess a different author by title',()=>{
 assert.match(bookCover('pride-and-prejudice'),/data-offline-cover="\/covers\/pride-and-prejudice.jpg"/);
 assert.match(bookCover('emma'),/15265916-M/);
 assert.match(bookCover('OL66513W','Emma'),/15265916-M/);
 assert.match(bookCover('OL999W','Emma','',{cover_id:4242}),/4242-M/);
 assert.doesNotMatch(bookCover('manual-unrelated','Emma'),/<img/);
 assert.doesNotMatch(bookCover('manual-test','New','',{cover_url:'https://example.org/test.jpg'}),/<img/);
 assert.match(bookCover('manual-test','A & B'),/A &amp; B/);
});
