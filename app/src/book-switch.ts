// Keep the original picker mounted, including search results added to its select.
export function bookSwitch(previous:string, next:string) {
 const sheet=document.createElement('dialog');
 sheet.id='switch-book';
 sheet.setAttribute('aria-modal','true');
 sheet.setAttribute('aria-labelledby','switch-question');
 sheet.setAttribute('aria-describedby','switch-note');
 sheet.innerHTML=`<div class="sheet-handle"></div>
  <div class="switch-copy"><h2 id="switch-question" tabindex="-1"></h2><p id="switch-note" role="status"></p></div>
  <button type="button" class="primary">Finish and start next</button>
  <button type="button" class="secondary">Keep reading</button>`;
 const question=sheet.querySelector('h2')!, note=sheet.querySelector('p')!;
 const [yes,no]=sheet.querySelectorAll('button');
 let answer:((yes:boolean)=>void)|null=null;
 function choose(value:boolean) {
  if (!answer) return;
  yes.disabled=no.disabled=true;
  if(value)note.textContent='Saving…';
  const resolve=answer;
  answer=null;
  resolve(value);
 }
 const cancel=()=>choose(false);
 yes.onclick=()=>choose(true);
 no.onclick=cancel;
 sheet.oncancel=event=>{event.preventDefault();cancel();};
 document.body.append(sheet);
 const push=()=>history.pushState({switchBook:true},'');
 function back(){
  if (answer) cancel();
  else push();
 }
 window.addEventListener('popstate',back);
 push();
 return {
  cancel,
  ask(title=`Finish ${previous} and start ${next}?`, detail=`${previous} will move to Our shelf.`,
      action='Finish and start next', dismiss='Keep reading') {
   question.textContent=title;
   note.textContent=detail;
   yes.textContent=action;
   no.textContent=dismiss;
   yes.disabled=no.disabled=false;
   if (!sheet.open) sheet.showModal();
   question.parentElement!.scrollTop=0;
   question.focus();
   return new Promise<boolean>(resolve=>{answer=resolve;});
  },
  close(){
   window.removeEventListener('popstate',back);
   if (history.state?.switchBook) history.back();
   sheet.close();
   sheet.remove();
  }
 };
}
