import { esc } from './domain.ts';
import { icon, spot } from './design.ts';
export type RPC=(name:string,args?:Record<string,unknown>)=>Promise<any>;
export interface Take {mine?:boolean;signed_name:string;id:string;parent_id:string|null;body:string|null;page:number|null;did_not_finish:boolean;sealed:boolean;sips:number;sipped:boolean;reply_count:number;created_at:string}
export interface Reading {different_edition?:boolean;book:any;my_page:number;my_finished:boolean;my_did_not_finish:boolean;sharing:boolean;meeting_mark:number|null;members:{user_id:string;display_name:string;page:number;finished:boolean}[]}
export interface ClubNotification {id:string;club_id:string;kind:'new_take'|'vote_opened'|'meeting_reminder'|'join_request';target_id:string;created_at:string;read_at:string|null}
export const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const canSign=(name:string)=>!!name.trim()&&name.trim().toLowerCase()!=='anonymous';
export function takePayload(club:string,book:string,body:string,page:number,name:string,different:boolean,parent:string|null=null){
 body=body.trim();
 if(!body||[...body].length>280)throw Error('Write a thought between 1 and 280 characters.');
 if(!Number.isInteger(page)||page<1)throw Error('Choose a page in the book.');
 if(!canSign(name))throw Error('Add a display name first.');
 return {p_club:club,p_book:book,p_body:body,p_page:page,p_name:name.trim(),p_different:different,p_parent:parent};
}
export function signed(t:Take){
 return t.sealed===false&&!!t.body&&canSign(t.signed_name||'')&&Number.isInteger(t.page)&&(t.page??0)>0;
}
// One ribbon, wherever a signed bookmark shows up.
export const stitch=`<svg class="bookmark-stitch" viewBox="0 0 40 70" aria-hidden="true"><path fill="var(--pink)" d="M0 0H40V70L20 57L0 70Z"/><path fill="none" stroke="var(--wine)" stroke-dasharray="3 3" d="M5 3V57M35 3V57"/><path fill="none" stroke="var(--wine)" stroke-width="2" d="M20 30Q4 15 15 14L20 17Q25 11 29 16Q30 20 20 30Z"/></svg>`;
export function takeCard(t:Take,name:string,thread=false):string{
 if(!signed(t))return '';
 const id=esc(t.id),mine=t.mine===true,kind=t.parent_id?'reply':'bookmark';
 return `<article class="bookmark-note" data-take-id="${id}">
  <header>
   ${stitch}
   <div><strong>${esc(t.signed_name)}</strong><small>Page ${t.page}</small></div>
   <button data-content="${id}" data-kind="take" data-mine="${mine}" data-label="${kind==='reply'?'Reply':'Bookmark'}" aria-label="${mine?`Delete my ${kind}`:`Report, hide, or block this ${kind}`}">···</button>
  </header>
  <p>${esc(t.body!)}</p>
  ${mine&&!t.parent_id?`<button class="bookmark-send" data-seal="${id}">${icon('lock')} Send sealed</button>`:''}
  ${thread?'':`<button class="bookmark-action" data-thread="${id}">${t.reply_count?`Read ${t.reply_count} ${t.reply_count===1?'reply':'replies'}`:canSign(name)?`Reply as ${esc(name)}`:'Reply'}</button>`}
  ${thread||t.sips?`<button class="bookmark-sip" data-sip="${id}" data-sipped="${t.sipped}" aria-pressed="${t.sipped}">${spot('tea',24)} ${t.sipped?'Undo sip':'Sip'} · ${t.sips}</button>`:''}
 </article>`;
}
export class ReadingRequest {
 private key='';private request='';private makeID:()=>string;
 constructor(makeID=()=>crypto.randomUUID()){this.makeID=makeID;}
 values(club:string,book:string,page:number,finished:boolean,dnf:boolean,different=false){
  if(!Number.isInteger(page)||page<0||finished&&dnf)throw Error('Choose a valid page and one reading status.');
  const key=JSON.stringify([club,book,page,finished,dnf,different]);if(this.key!==key){this.key=key;this.request=this.makeID();}
  return {p_club:club,p_book:book,p_page:page,p_finished:finished,p_dnf:dnf,p_request:this.request};
 }
 clear(){this.key='';this.request='';}
}
export type CardKind='bookmark'|'vote'|'meeting';
export function messageLink(kind:'take'|CardKind,id:string){if(kind==='take'||!uuid.test(id))throw Error('This card is unavailable.');return `https://meetbookish.com/imessage/v2/${kind}/${id}`;}
