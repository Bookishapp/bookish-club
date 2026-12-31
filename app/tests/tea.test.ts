import test from 'node:test';
import assert from 'node:assert/strict';
import { takePayload, takeCard, ReadingRequest, messageLink } from '../src/tea.ts';
test('signed bookmarks require a name, a positive page, and a short thought',()=>{
 const take=takePayload('club','book',' A thought ',205,'Cleo',false,'parent');
 assert.deepEqual(take,{p_club:'club',p_book:'book',p_body:'A thought',p_page:205,p_name:'Cleo',p_different:false,p_parent:'parent'});
 for(const page of [-1,0,NaN,1.5])assert.throws(()=>takePayload('c','b','Words',page,'Cleo',false));
 assert.throws(()=>takePayload('c','b','Words',12,' ',true));
 for(const body of [' ','x'.repeat(281)])assert.throws(()=>takePayload('c','b',body,1,'Cleo',false));
});
const note={id:'take',parent_id:null,body:'<script>bad</script>',page:210,did_not_finish:false,sealed:false,sips:3,sipped:true,reply_count:0,created_at:'',signed_name:'Iris & Co'};
test('sealed or unsigned rows render no markup',()=>{
 for(const change of [{sealed:true},{body:null},{signed_name:''},{signed_name:'  '},{page:null}])assert.equal(takeCard({...note,...change},'Cleo'),'');
});
test('open bookmarks escape names and text and have no share link',()=>{
 const card=takeCard(note,'Cleo');
 assert.match(card,/Iris &amp; Co/);assert.match(card,/Reply as Cleo/);
 assert.match(card,/&lt;script&gt;/);assert.match(card,/aria-pressed="true"/);assert.match(card,/data-thread="take"/);assert.doesNotMatch(card,/<script>|data-card|Anonymous/);
});
test('reading log retries reuse the request ID until the values change',()=>{
 const r=new ReadingRequest(()=> 'request-'+Math.random());const a=r.values('c','b',12,false,false);
 assert.deepEqual(r.values('c','b',12,false,false),a);assert.notEqual(r.values('c','b',13,false,false).p_request,a.p_request);
 assert.throws(()=>r.values('c','b',13,true,true));r.clear();assert.notEqual(r.values('c','b',12,false,false).p_request,a.p_request);
});
test('message links contain only kind and resource identity',()=>{
 const id='10000000-0000-4000-8000-000000000001';assert.throws(()=>messageLink('take',id));for(const kind of ['bookmark','vote'] as const)assert.equal(messageLink(kind,id),`https://meetbookish.com/imessage/v2/${kind}/${id}`);assert.throws(()=>messageLink('take','bad?token=secret'));
});
