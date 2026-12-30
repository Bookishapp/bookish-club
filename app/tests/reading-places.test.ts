import test from 'node:test';
import assert from 'node:assert/strict';
import {readingView} from '../src/tea-views.ts';

const book={id:'emma',title:'Emma'};
const reading={book,my_page:75,my_finished:false,my_did_not_finish:false,sharing:true,meeting_mark:100,members:[
 {user_id:'a',display_name:'Mira',page:120,finished:false},
 {user_id:'b',display_name:'Nora',page:75,finished:false},
 {user_id:'c',display_name:'<Sage>',page:300,finished:true}
]};
test('shared places keep club order, escape names, and show real reader states',()=>{
 const view=readingView(book,reading,'','b');
 assert.match(view,/Mira.*Page 120.*You.*Page 75.*&lt;Sage&gt;.*Finished/s);
 assert.match(view,/Club night · Page 100/);
 assert.doesNotMatch(view,/Nora|<Sage>/);
 assert.match(view,/Your club can see your logged page/);
});
test('no private bookmarks leak into a loading, empty, or failed shelf',()=>{
 for(const view of [readingView(book,null,'','a'),readingView(book,{...reading,members:[],sharing:false},'','b'),readingView(book,reading,'Try again','a')]){
  assert.doesNotMatch(view,/Mira|Nora|Page 75|Page 120/);
 }
 assert.match(readingView(book,reading,'Could not load','a'),/refresh-reading/);
});
