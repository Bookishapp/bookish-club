import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import type { AppPlugin } from '@capacitor/app';
import type { LocalNotificationsPlugin } from '@capacitor/local-notifications';
export const isNative = Capacitor.isNativePlatform();
export const isIOS = Capacitor.getPlatform() === 'ios';
export const isAndroid = Capacitor.getPlatform() === 'android';
// Typed native proxies. Plugins are installed by cap sync from package.json.
// Browser previews deliberately use local equivalents and never pretend to schedule iOS reminders.
const Preferences = registerPlugin<{ get(o: {key:string}):Promise<{value:string|null}>; set(o:{key:string;value:string}):Promise<void>; remove(o:{key:string}):Promise<void> }>('Preferences');
const Geolocation = registerPlugin<{ requestPermissions():Promise<{location:string;coarseLocation?:string}>; getCurrentPosition(o:object):Promise<{coords:{latitude:number;longitude:number}}> }>('Geolocation');
const Share = registerPlugin<{ share(o:{title:string;text:string;url:string;dialogTitle:string}):Promise<void> }>('Share');
export const Notifications = registerPlugin<LocalNotificationsPlugin>('LocalNotifications');
export const NativeApp = registerPlugin<AppPlugin>('App');
export const CityMap = registerPlugin<{ present(o:{cities:{key:string;name:string;count:number;lat:number;lng:number}[];selected?:string}):Promise<{cityKey?:string}> }>('BookishMap');
export async function readStore<T>(key:string, fallback:T):Promise<T> {
  try { const raw = isNative ? (await Preferences.get({key:`bookish.${key}`})).value : localStorage.getItem(`bookish.${key}`); return raw == null ? fallback : JSON.parse(raw); } catch { return fallback; }
}
export async function writeStore(key:string, value:unknown) {
  const raw = JSON.stringify(value);
  if (isNative) await Preferences.set({key:`bookish.${key}`,value:raw});
  else localStorage.setItem(`bookish.${key}`,raw);
}
export async function locate() {
  if (isNative) {
    const p = await Geolocation.requestPermissions();
    if (p.location !== 'granted' && !(isAndroid && p.coarseLocation === 'granted')) throw new Error('Pick a city below to find your next book club. Location can be enabled in Settings.');
    const { coords } = await Geolocation.getCurrentPosition({enableHighAccuracy:false,timeout:12000,maximumAge:300000});
    return {lat:coords.latitude,lng:coords.longitude};
  }
  return new Promise<{lat:number;lng:number}>((resolve,reject) => navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude}),()=>reject(new Error('Pick a city below to find your next book club.')), {enableHighAccuracy:false,timeout:12000}));
}
export async function shareClub(title:string,url:string) {
  if (isNative) await Share.share({title,text:`Pull up a chair at ${title}.`,url,dialogTitle:'Share this club'});
  else if (navigator.share) await navigator.share({title,url});
  else { await navigator.clipboard.writeText(url); return 'Club link copied. Pass it on!'; }
}
export async function remoteJSON(url:string, body?:unknown) {
  if (isNative) {
    // Native HTTP avoids browser CORS without broadening the edge functions' origin allow-list.
    const response = await CapacitorHttp.request({url,method:body?'POST':'GET',headers:{'Content-Type':'application/json','Accept':'application/json','Cache-Control':'no-cache'},...(body?{data:body}:{}),responseType:'json',connectTimeout:12000,readTimeout:15000});
    return {ok:response.status>=200 && response.status<300,data:response.data};
  }
  const r = await fetch(url,{cache:'no-store',method:body?'POST':'GET',...(body?{body:JSON.stringify(body),headers:{'Content-Type':'application/json'}}:{}),signal:AbortSignal.timeout(15000)});
  return {ok:r.ok,data:await r.json()};
}

export async function requestJSON(url:string,options:{method:string;body?:unknown;headers:Record<string,string>}) {
 const headers={'Content-Type':'application/json','Accept':'application/json',...options.headers};
 const decode=(data:unknown)=>{
  if(typeof data!=='string'||!data)return data||null;
  try{return JSON.parse(data);}catch{return null;}
 };
 if(isNative){const r=await CapacitorHttp.request({url,method:options.method,headers,...(options.body===undefined?{}:{data:options.body}),responseType:'json',connectTimeout:12000,readTimeout:15000});return {ok:r.status>=200&&r.status<300,status:r.status,data:r.status>=200&&r.status<300?r.data:decode(r.data)};}
 const r=await fetch(url,{method:options.method,headers,cache:'no-store',...(options.body===undefined?{}:{body:JSON.stringify(options.body)}),signal:AbortSignal.timeout(15000)});
 const raw=await r.text();return {ok:r.ok,status:r.status,data:r.ok&&raw?JSON.parse(raw):decode(raw)};
}

export const MessageCards=registerPlugin<{share(o:{card:Record<string,unknown>}):Promise<{status?:string}|void>;saveCalendar(o:{content:string;fileName:string}):Promise<void>;updateWidgets(o:{snapshot:Record<string,unknown>}):Promise<void>;clearWidgets():Promise<void>}>('BookishMessages');
export async function requestText(url:string,headers:Record<string,string>){
 if(isNative){const r=await CapacitorHttp.request({url,method:'GET',headers,responseType:'text',connectTimeout:12000,readTimeout:15000});return {ok:r.status>=200&&r.status<300,status:r.status,data:r.data};}
 const r=await fetch(url,{method:'GET',headers,cache:'no-store',signal:AbortSignal.timeout(15000)});return{ok:r.ok,status:r.status,data:await r.text()};
}
export async function saveCalendarFile(content:string){
 if(isNative){await MessageCards.saveCalendar({content,fileName:'bookish-meeting.ics'});return;}
 const url=URL.createObjectURL(new Blob([content],{type:'text/calendar;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='bookish-meeting.ics';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}

export async function shareBookSuggestion(title:string){
 const url=`https://openlibrary.org/search?q=${encodeURIComponent(title)}`,text=`Would you read ${title} with us?`;
 if(isNative)await Share.share({title:'A book for our club',text,url,dialogTitle:'Suggest a book'});
 else if(navigator.share)await navigator.share({title,text,url});
 else await navigator.clipboard.writeText(`${text} ${url}`);
}

// Capacitor Share rejects when Android's chooser is dismissed. Other failures
// still reach the reader so they can retry or use another sharing destination.
export function isShareCancellation(error:unknown){
 const e=error as {name?:string;message?:string}|null;
 return e?.name==='AbortError'||typeof e?.message==='string'&&/^Share cancel(?:ed|led)\.?$/i.test(e.message);
}
export async function shareCard(kind:'bookmark'|'vote'|'meeting',url:string,from=''){
 const copy={
  bookmark:{title:'A sealed bookmark on Bookish',text:`${from} left you a sealed bookmark. It opens in Bookish when you get there.`,dialogTitle:'Send a sealed bookmark'},
  vote:{title:'Our next read on Bookish',text:'Open Bookish to choose our next book.',dialogTitle:'Share a book vote'},
  meeting:{title:'Bookish club night',text:'Open Bookish to RSVP and see the bring list.',dialogTitle:'Share club night'},
 }[kind];
 if(isNative)await Share.share({...copy,url});
 else if(navigator.share)await navigator.share({title:copy.title,text:copy.text,url});
 else await navigator.clipboard.writeText(url);
}
