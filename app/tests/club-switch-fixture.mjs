// In-memory app bundle and database. Run from app, with no server or network.
import {build} from 'vite';
import {readFile} from 'node:fs/promises';
import {fixture,host,reader} from '../../tests/backend/helpers/tea-db.mjs';

export async function setup(){
 const bundle=await build({configFile:false,logLevel:'silent',build:{write:false,minify:false}});
 const files=bundle.output;
 const script=files.find(x=>x.isEntry).code.replaceAll(/https:\/\/[a-z0-9]+\.supabase\.co/g,'http://localhost');
 const css=files.find(x=>x.fileName.endsWith('.css')).source;
 const books=JSON.parse(await readFile('public/data/books.json','utf8'));
 const cwd=process.cwd();
 process.chdir('..');
 let f;
 try{
  f=await fixture();
  const packet=await readFile('supabase/packets/apply-20.sql','utf8');
  await f.db.exec(/create or replace function public\.bookish_my_vote[\s\S]*?grant execute on function public\.bookish_my_vote\(uuid\) to authenticated;/.exec(packet)[0]);
 }finally{process.chdir(cwd);}
 let pending=Promise.resolve();
 const calls=[],failures=new Map();
 async function rpc(user,name,args){
  calls.push(name);
  if(failures.has(name)){
   const message=failures.get(name);
   failures.delete(name);
   throw Error(message);
  }
  const keys=Object.keys(args);
  if(!/^bookish_[a-z_]+$/.test(name)||keys.some(k=>!/^p_[a-z_]+$/.test(k)))throw Error('Unexpected RPC');
  const [proc]=await f.q("select proretset from pg_proc where proname=$1 and pronamespace='public'::regnamespace",[name]);
  const call='public.'+name+'('+keys.map((key,i)=>key+' => $'+(i+1)).join(',')+')';
  const rows=await f.as(user,proc.proretset?'select * from '+call:'select '+call+' as v',Object.values(args));
  return proc.proretset?rows:rows[0].v;
 }
 async function respond(url,body={},user=host){
  const path=new URL(url,'http://localhost').pathname;
  if(path==='/data/books.json')return books;
  if(path.endsWith('/bookish-auth'))return body.action==='start'?{ok:true}:{session:{access_token:user,refresh_token:user,expires_in:3600,user:{id:user,email:body.email}}};
  if(path.startsWith('/functions/'))return {ok:true,clubs:[],national:[],city:[],next:[]};
  if(path.endsWith('search.json'))return {docs:[{key:'/works/OL23166W',title:'East of Eden',author_name:['John Steinbeck'],first_publish_year:1952,cover_i:123}]};
  if(path.startsWith('/rest/v1/rpc/')){
   const task=pending.then(()=>rpc(user,path.split('/').pop(),body));
   pending=task.catch(()=>{});
   return task;
  }
  return {};
 }
 const current=async()=> (await f.rpc(reader,'bookish_club_home',[f.club])).current_book;
 return {script,css,respond,calls,failures,current,f,reader,host};
}
