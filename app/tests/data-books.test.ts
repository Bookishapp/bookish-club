import test from 'node:test';
import assert from 'node:assert/strict';
import { data, rememberBook, serverBook } from '../src/data.ts';

test('a shared book reload replaces local outside metadata while keeping curated metadata first',async()=>{
 const curated={id:'yellowface',t:'Yellowface',a:'R. F. Kuang',p:336,ol:'OL123W',c:123,m:['fight']};
 data.books=[curated];
 await rememberBook({id:'OL222W',t:'Local title',a:'Local author',p:null,ol:'OL222W',c:null,m:[]});
 await rememberBook(serverBook({id:'OL222W',title:'Shared canonical title',authors:['Shared author'],pages:250,ol_work_id:'OL222W',cover_id:98765}));
 assert.equal(data.books.length,2);assert.equal(data.books[1].t,'Shared canonical title');
 assert.equal(data.books[1].a,'Shared author');assert.equal(data.books[1].c,98765);
 assert.deepEqual(data.books[1].m,[]);
 await rememberBook({...curated,t:'A changed title',m:[]});
 assert.equal(data.books[0],curated);
});
