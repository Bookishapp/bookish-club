import { esc } from './domain.ts';
import { appAsset } from './paths.ts';

type City = {key:string;lat:number;lng:number;count:number};
type Point = City & {x:number;y:number};
type Frame = {x:number;y:number;scale:number};
const nation:Frame={x:0,y:0,scale:1};
let frames:Frame[]=[];
export function resetAtlas(){frames=[];}

// Match the projection of the local Census state outlines, including both insets.
function project(city:City):Point {
 const {key,lat,lng}=city;
 if(key.endsWith(', AK'))return {...city,x:((lng>0?lng-360:lng)+189)*3+4,y:(73-lat)*6+489};
 if(key.endsWith(', HI'))return {...city,x:(lng+161)*13+222,y:(23-lat)*18+536};
 return {...city,x:(lng+127)*16,y:(52-lat)*21};
}

export function drawAtlas(el:HTMLElement,groups:City[],selection:string){
 const points=groups.map(project).filter(c=>c.x>=0&&c.x<=1000&&c.y>=0&&c.y<=634);
 if(!points.length){el.textContent='These clubs have no map location yet. Browse the list below.';return;}
 const width=el.clientWidth||360;
 const radius=43*1000/width;
 function paint(){
  const frame=frames.at(-1)||nation;
  const clusters:{x:number;y:number;cities:Point[]}[]=[];
  for(const city of points){
   const x=(city.x-frame.x)*frame.scale,y=(city.y-frame.y)*frame.scale;
   if(x<0||x>1000||y<0||y>634)continue;
   const match=clusters.find(c=>Math.hypot(c.x-x,c.y-y)<radius);
   if(match)match.cities.push(city);
   else clusters.push({x,y,cities:[city]});
  }
  if(!clusters.length&&frames.length){resetAtlas();paint();return;}
  const buttons=clusters.map(({x,y,cities},i)=>{
   const count=cities.reduce((n,c)=>n+c.count,0);
   const single=cities.length===1;
   const label=single?cities[0].key:cities.length+' cities near '+cities[0].key;
   return `<button class="atlas-dot map-cluster" ${single?'data-map-city="'+esc(cities[0].key)+'"':'data-zoom="'+i+'"'} style="left:${x/10}%;top:${y/6.34}%" aria-label="${esc(label)}, ${count} clubs${single?'':', zoom in'}">${count}</button>`;
  }).join('');
  el.innerHTML=`<div class="city-map atlas-chart"><div class="atlas-crop"><img src="${appAsset('img/states.svg')}" alt="" style="width:${frame.scale*100}%;left:${-frame.x*frame.scale/10}%;top:${-frame.y*frame.scale/6.34}%"></div>${buttons}</div>
   <div class="atlas-help">${frames.length?'<button data-out>Zoom out</button>':'<span>Tap a number to explore.</span>'}<span>City centers only</span></div>
   <div class="atlas-browse"><div class="atlas-cities">${(frames.length?clusters.flatMap(c=>c.cities):groups).map(c=>`<button data-map-city="${esc(c.key)}" aria-pressed="${c.key===selection}">${esc(c.key)} <b>${c.count}</b></button>`).join('')}</div><button class="atlas-next" aria-label="Show more cities">›</button></div>`;
  const rail=el.querySelector<HTMLElement>('.atlas-cities')!;
  const next=el.querySelector<HTMLButtonElement>('.atlas-next')!;
  next.hidden=rail.scrollWidth<=rail.clientWidth;
  next.onclick=()=>rail.scrollTo({left:rail.scrollLeft+rail.clientWidth>=rail.scrollWidth-2?0:rail.scrollLeft+rail.clientWidth*.8,behavior:'smooth'});
  el.querySelectorAll<HTMLButtonElement>('[data-zoom]').forEach(btn=>btn.onclick=()=>{
   const members=clusters[Number(btn.dataset.zoom)].cities;
   const xs=members.map(c=>c.x),ys=members.map(c=>c.y);
   const left=Math.min(...xs),top=Math.min(...ys),right=Math.max(...xs),bottom=Math.max(...ys);
   const scale=Math.min(512,720/(right-left),430/(bottom-top));
   if(scale<=frame.scale*1.01){
    el.querySelectorAll<HTMLButtonElement>('.atlas-cities button').forEach(b=>b.hidden=!members.some(c=>c.key===b.dataset.mapCity));
    el.querySelector<HTMLButtonElement>('.atlas-cities button:not([hidden])')?.focus();
    return;
   }
   frames.push({x:(left+right)/2-500/scale,y:(top+bottom)/2-317/scale,scale});
   paint();
   el.querySelector<HTMLButtonElement>('[data-out]')?.focus({preventScroll:true});
  });
  const back=el.querySelector<HTMLButtonElement>('[data-out]');
  if(back)back.onclick=()=>{frames.pop();paint();};
 }
 paint();
}
