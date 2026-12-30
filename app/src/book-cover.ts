import { data, findBook } from './data.ts';
import { esc, googleBookCover } from './domain.ts';
import type { Book } from './domain.ts';
import { appAsset } from './paths.ts';

// Identification thumbnails from the existing Open Library
// catalog. Newly added catalog books can still load their Open Library cover.
const bundled:Record<string,string> = {
  "fourth-wing": "Fourth Wing",
  "iron-flame": "Iron Flame",
  "onyx-storm": "Onyx Storm",
  "yellowface": "Yellowface",
  "babel": "Babel",
  "the-god-of-the-woods": "The God of the Woods",
  "the-housemaid": "The Housemaid",
  "funny-story": "Funny Story",
  "book-lovers": "Book Lovers",
  "beach-read": "Beach Read",
  "james": "James",
  "remarkably-bright-creatures": "Remarkably Bright Creatures",
  "lessons-in-chemistry": "Lessons in Chemistry",
  "tomorrow-and-tomorrow-and-tomorrow": "Tomorrow, and Tomorrow, and Tomorrow",
  "the-seven-husbands-of-evelyn-hugo": "The Seven Husbands of Evelyn Hugo",
  "daisy-jones-and-the-six": "Daisy Jones & The Six",
  "a-court-of-thorns-and-roses": "A Court of Thorns and Roses",
  "a-court-of-mist-and-fury": "A Court of Mist and Fury",
  "the-silent-patient": "The Silent Patient",
  "gone-girl": "Gone Girl",
  "where-the-crawdads-sing": "Where the Crawdads Sing",
  "the-thursday-murder-club": "The Thursday Murder Club",
  "the-man-who-died-twice": "The Man Who Died Twice",
  "the-love-hypothesis": "The Love Hypothesis",
  "normal-people": "Normal People",
  "intermezzo": "Intermezzo",
  "pride-and-prejudice": "Pride and Prejudice",
  "jane-eyre": "Jane Eyre",
  "rebecca": "Rebecca",
  "a-little-life": "A Little Life",
  "the-kite-runner": "The Kite Runner",
  "klara-and-the-sun": "Klara and the Sun",
  "never-let-me-go": "Never Let Me Go",
  "the-midnight-library": "The Midnight Library",
  "circe": "Circe",
  "the-song-of-achilles": "The Song of Achilles",
  "the-night-circus": "The Night Circus",
  "the-name-of-the-wind": "The Name of the Wind",
  "tress-of-the-emerald-sea": "Tress of the Emerald Sea",
  "the-priory-of-the-orange-tree": "The Priory of the Orange Tree",
  "the-invisible-life-of-addie-larue": "The Invisible Life of Addie LaRue",
  "project-hail-mary": "Project Hail Mary",
  "big-little-lies": "Big Little Lies",
  "and-then-there-were-none": "And Then There Were None",
  "mexican-gothic": "Mexican Gothic",
  "piranesi": "Piranesi",
  "verity": "Verity",
  "it-ends-with-us": "It Ends with Us",
  "educated": "Educated",
  "demon-copperhead": "Demon Copperhead",
  "small-things-like-these": "Small Things Like These",
  "convenience-store-woman": "Convenience Store Woman",
  "before-the-coffee-gets-cold": "Before the Coffee Gets Cold",
  "the-house-in-the-cerulean-sea": "The House in the Cerulean Sea",
  "legends-and-lattes": "Legends & Lattes",
  "the-women": "The Women",
  "the-nightingale": "The Nightingale",
  "hello-beautiful": "Hello Beautiful",
  "the-covenant-of-water": "The Covenant of Water",
  "crying-in-h-mart": "Crying in H Mart",
  "killers-of-the-flower-moon": "Killers of the Flower Moon",
  "the-wedding-people": "The Wedding People",
  "sandwich": "Sandwich"
};

export const classicBooks:Record<string,{title:string;author:string;color:string}>={
 'pride-and-prejudice':{title:'Pride and Prejudice',author:'Jane Austen',color:'pink'},
 emma:{title:'Emma',author:'Jane Austen',color:'pink'},
 'anne-of-green-gables':{title:'Anne of Green Gables',author:'L. M. Montgomery',color:'orange'},
 'wuthering-heights':{title:'Wuthering Heights',author:'Emily Brontë',color:'lilac'},
 'north-and-south':{title:'North and South',author:'Elizabeth Gaskell',color:'sand'},
 persuasion:{title:'Persuasion',author:'Jane Austen',color:'blue'},
 'jane-eyre':{title:'Jane Eyre',author:'Charlotte Brontë',color:'green'},
 'the-secret-garden':{title:'The Secret Garden',author:'Frances Hodgson Burnett',color:'mint'},
 'little-women':{title:'Little Women',author:'Louisa May Alcott',color:'yellow'},
 'sense-and-sensibility':{title:'Sense and Sensibility',author:'Jane Austen',color:'lilac'}
};
// Open Library work and cover IDs matched by title and author. Use direct
// thumbnail URLs for titles outside the offline bundle, never artwork by genre.
const editions:Record<string,[string,number,string]>={
 'pride-and-prejudice':['OL66554W',12645114,'Pride and Prejudice'],
 'jane-eyre':['OL1095427W',109090,'Jane Eyre'],
 'emma':['OL66513W',15265916,'Emma'],
 'anne-of-green-gables':['OL77746W',6460024,'Anne of Green Gables'],
 'wuthering-heights':['OL21177W',109038,'Wuthering Heights'],
 'north-and-south':['OL1103203W',8242253,'North and South'],
 'persuasion':['OL66544W',9279141,'Persuasion'],
 'the-secret-garden':['OL69612W',2324918,'The Secret Garden'],
 'little-women':['OL29983W',8775559,'Little Women'],
 'sense-and-sensibility':['OL66562W',12640000,'Sense and Sensibility'],
 'mistborn-the-final-empire':['OL5738148W',15164217,'Mistborn: The Final Empire'],
 'the-guest-list':['OL20742637W',10121450,'The Guest List'],
 'the-vegetarian':['OL17334243W',10226571,'The Vegetarian']
};
const byTitle=new Map([
 ...Object.entries(bundled).map(([id,title])=>[title.toLowerCase(),id] as const),
 ...Object.entries(editions).map(([id,[,,title]])=>[title.toLowerCase(),id] as const)
]);
const workCovers=new Map(Object.values(editions).map(([work,cover])=>[work,cover]));
type CoverInfo={cover_url?:string|null;cover_style?:string;cover_id?:number|null};
function libraryCover(id?:number|null){
 return id && Number.isSafeInteger(id) && id>0 ? `https://covers.openlibrary.org/b/id/${id}-M.jpg?default=false` : null;
}
export function bookCover(id?:string,title='',className='',metadata?:CoverInfo,result?:Book):string {
 const book=result||(id?findBook(id):undefined)||data.books.find(b=>!id&&!!title&&b.t.toLowerCase()===title.toLowerCase());
 const color=book?.style?.cb&&/^#[0-9a-f]{6}$/i.test(book.style.cb)?book.style.cb:'#f7f4f7';
 const key=book?.id||id||byTitle.get(title.trim().toLowerCase())||'';
 const offline=Object.hasOwn(bundled,key);
 const entry=Object.hasOwn(editions,key)?editions[key]:undefined;
 const name=book?.t||title||(offline?bundled[key]:entry?.[2])||'Book cover unavailable';
  const remote=metadata?.cover_url&&/^https:\/\/covers\.openlibrary\.org\/b\/id\/[0-9]+-[SML]\.(?:jpg|webp)(?:\?default=false)?$/.test(metadata.cover_url)?metadata.cover_url:null;
  const local=offline?appAsset(`covers/${key}.jpg`):null;
  // The hand-matched edition wins over whichever scan the catalog happened to keep.
  const source=libraryCover(entry?.[1])||remote||local||libraryCover(metadata?.cover_id)
    ||googleBookCover(book?.cover)||libraryCover(book?.c)||libraryCover(workCovers.get(key));
  const fallback=local&&source!==local?` data-offline-cover="${esc(local)}"`:'';

  return `<span style="--book-color:${color}" class="community-book-cover ${esc(className)} cover-style-${esc(['green','wine','pink','yellow'].includes(metadata?.cover_style||'')?metadata!.cover_style!:'neutral')}"><span class="cover-fallback">${esc(name)}</span>${source?`<img src="${esc(source)}" referrerpolicy="no-referrer"${fallback} alt="Cover of ${esc(name)}" loading="lazy">`:''}</span>`;
}
