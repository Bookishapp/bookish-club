import test from 'node:test';
import assert from 'node:assert/strict';
import { bookCover } from '../src/book-cover.ts';
import { data } from '../src/data.ts';

test('current book resolves a real bundled cover by title when directory omits its id', () => {
  const markup = bookCover(undefined, 'The Midnight Library');
  assert.match(markup, /covers\/the-midnight-library\.jpg/);
  assert.match(markup, /alt="Cover of The Midnight Library"/);
});

test('unknown book retains its actual title without substituting an unrelated cover', () => {
  const markup = bookCover('unknown-book', '<My Book>');
  assert.match(markup, /&lt;My Book&gt;/);
  assert.doesNotMatch(markup, /<img/);
  assert.match(markup,/cover-style-neutral/);
});

test('catalog covers retain the Open Library source when no bundled copy exists', () => {
  data.books = [{id:'test-book', t:'A Test Book', a:'Reader', c:12345, p:null, ol:null, m:[]}];
  assert.match(bookCover('test-book'), /covers\.openlibrary\.org\/b\/id\/12345-M\.jpg/);
});
test('server cover metadata displays an unfamiliar current book with a safe fallback',()=>{
 assert.match(bookCover('new-book','A New Story','',{cover_url:'https://covers.openlibrary.org/b/id/123-M.jpg',cover_style:'green'}),/123-M.jpg/);
 assert.doesNotMatch(bookCover('new-book','A New Story','',{cover_url:'javascript:alert(1)'}),/<img/);
});
test('an explicit outside book id keeps its own cover when its title matches a classic',()=>{
 data.books=[{id:'OL999W',t:'Emma',a:'A Different Author',c:98765,p:null,ol:'OL999W',m:[]}];
 const markup=bookCover('OL999W','Emma');
 assert.match(markup,/98765-M.jpg/);assert.doesNotMatch(markup,/cover-emma.png/);
});
test('an explicit unknown id cannot borrow a bundled book cover just from its title',()=>{
 data.books=[{id:'the-midnight-library',t:'The Midnight Library',a:'Matt Haig',c:123,p:null,ol:null,m:[]}];
 const markup=bookCover('OL888W','The Midnight Library','',{cover_url:'https://covers.openlibrary.org/b/id/98765-M.jpg'});
 assert.match(markup,/98765-M.jpg/);assert.doesNotMatch(markup,/covers\/the-midnight-library.jpg/);
});
