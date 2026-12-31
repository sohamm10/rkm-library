/* Each theme: palette, two typefaces, a background texture and a machine. */
(()=>{
const F={lime:"'Limelight'",rozha:"'Rozha One'",fell:"'IM Fell English'",yatra:"'Yatra One'",elite:"'Special Elite'",right:"'Righteous'",
 sans:"'Alegreya Sans'",voll:"'Vollkorn'",cour:"'Courier Prime'"};
const K=['bg','ink','mute','card','cink','cmute','line','accent','on','lamp','lampink','needle','body','metal'];
const t=(id,name,note,cols,fd,fb,tex,mach,r)=>{const c={};cols.split(' ').forEach((v,i)=>c[K[i]]='#'+v);return{id,name,note,c,fd:F[fd],fb:F[fb],tex,mach,r}};
window.THEMES=[
t('valve','Valve Radio','Walnut cabinet, amber dial','3a2013 f8e6c4 d9bb95 f3e3bf 2c170c 6b4c34 d4b988 8c2f12 fff3dc ffc65c 3d1c05 b3160c 7a4526 c99a4b','lime','sans','wood','radio',10),
t('bakelite','Kitchen Bakelite','Fifties set on a mint shelf','a9c8b8 15302a 2b4841 fbf4df 1d2b27 53655e cfcfb4 8f1d2c ffffff fff0b8 3a2b0c c3152a 7c1f2b e8d9a8','right','sans','speckle','radio',18),
t('parchment','Parchment','Foxed page, old English type','d9bd87 2f1c0a 573b1c ecd9ae 2f1c0a 644724 bf9d62 7a1f14 fdf0d0 f5e6bd 3a220b 7a1f14 5a3417 b08a3e','fell','voll','parchment','gramophone',3),
t('puthi','Palm-leaf Puthi','A strung Bengali manuscript','c9b26f 241b07 4b3d17 dfcd93 241b07 574820 a58e4c 2f4a1e f6efd0 efe0a8 2a1f08 8a1c0f 3d2d12 a5812f','voll','voll','leaf','reel',2),
t('shellac','Shellac and Brass','Green baize, brass tonearm','12302a f1e7c8 b9c4a5 1c433a f4ebcf b8c6a9 34604f e3b74f 221703 f3d689 33230a a8200f 47230f d8a83f','lime','sans','baize','gramophone',6),
t('mixtape','Mixtape 1984','Car-stereo stripes','2f4f74 fdf1d6 ccd8e3 fbf0d9 1e2c40 56627a e0cfa8 b8370f ffffff ffd98a 3b2408 c23b12 23272e d9d2c2','right','sans','stripes','cassette',12),
t('studio','Studio Reel','Brushed steel tape deck','9aa1a0 101516 262e2f dfe2df 171c1d 4c5657 b3b9b6 a3160f ffffff fff3c9 2b2408 a3160f 3a4142 c8cdca','right','sans','steel','reel',4),
t('newsprint','Morning Newsprint','Ink on yesterday’s paper','d5d2c7 151513 45443e e6e3d9 151513 504f48 8d8b80 151513 f3f1e8 f3f1e8 151513 a51414 2a2a28 a5a399','rozha','voll','newsprint','gramophone',0),
t('catalogue','Card Catalogue','Typed cards, ruled lines','46543f f7f5e6 d5dcc6 fbf6e3 26251f 5c5a4d b9cbd6 a3202a ffffff fff3cf 2b2512 a3202a 5a4a33 b9a878','elite','cour','linen','cassette',2),
t('signboard','Painted Signboard','Enamel blue, chrome yellow','0f3f8a ffe14d cfe0ff fff6cf 10264f 4a5a7d e8cf7a c4161c ffffff ffe14d 10264f c4161c c4161c ffe14d','yatra','sans','rays','radio',8),
t('block','Indigo Block Print','Hand-stamped cloth','1b2450 f3e7d3 bcc2de f0e4cd 1b2146 5c5a72 d3c0a0 96241c ffffff f7dfa6 2a1a08 96241c 5c1a14 c79b55','rozha','voll','block','gramophone',4),
t('alpana','Alpana Floor','Rice paste on red earth','7e3320 fff5e6 f3cdb3 fdf3e4 3c150a 7a4a38 e7c6a8 8a2a14 ffffff ffe9c2 3c150a 8a2a14 4a1a0e e2b06a','yatra','voll','alpana','radio',14),
t('eye','Magic Eye','Green glow for night listening','0a1512 c9f2d4 8fb99f 11221c c9f2d4 8fb99f 234236 6fe39a 04170c 123a29 b6ffd0 ffb13d 1d2622 5f7a6b','elite','sans','grille','radio',8),
t('matchbox','Matchbox Label','Bright litho print','f2b21b 2a1200 5a3000 fff3c4 2a1200 6e4a20 e6b94c b5121b ffffff fff3c4 2a1200 b5121b 0d6b4d ffd34d','rozha','sans','rays','cassette',5)
];
window.TEXTURES=[['wood','Wood'],['grille','Radio grille'],['parchment','Parchment'],['leaf','Palm leaf'],['newsprint','Newsprint'],['linen','Book cloth'],['marble','Marbled endpaper'],['speckle','Terrazzo'],['steel','Brushed steel'],['baize','Baize'],['stripes','Stripes'],['rays','Sun rays'],['block','Block print'],['alpana','Alpana'],['plain','Plain']];
window.MACHINES=[['radio','Radio'],['gramophone','Gramophone'],['cassette','Cassette'],['reel','Reel deck']];
window.lookVars=th=>Object.entries(th.c).map(([k,v])=>`--${k}:${v}`).join(';')+`;--fd:${th.fd},Georgia,serif;--fb:${th.fb},Georgia,serif;--r:${th.r}px`;
window.getPref=(k,d)=>{try{return JSON.parse(localStorage.getItem('rkm.'+k))??d}catch{return d}};
window.setPref=(k,v)=>{try{localStorage.setItem('rkm.'+k,JSON.stringify(v))}catch{}};
/* Small on-device store, for a font file and for subtitles already written */
const db=()=>new Promise((ok,no)=>{const r=indexedDB.open('rkm',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const kvDo=(m,f)=>db().then(d=>new Promise((ok,no)=>{const q=f(d.transaction('kv',m).objectStore('kv'));q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)}));
window.kv={get:k=>kvDo('readonly',s=>s.get(k)).catch(()=>undefined),set:(k,v)=>kvDo('readwrite',s=>s.put(v,k))};
/* Fonts: '' follows the theme, 'site' is one font for every theme, the rest are the listener's own choice */
window.SITE_FONT='Alegreya Sans';
window.FONTS=['Roboto','Open Sans','Lato','Montserrat','Poppins','Inter','Noto Sans','Nunito','Raleway','Source Sans 3','Work Sans','Oswald','Merriweather','Playfair Display','Lora','PT Serif','EB Garamond','Libre Baskerville','Roboto Slab','Noto Serif'];
let fontFile='';
window.loadCustomFont=async c=>{
  if(!c)return false;
  if(c.kind==='file'){if(fontFile===c.name)return true;const b=await kv.get('font');if(!b)return false;const f=new FontFace('My font',b);await f.load();for(const o of [...document.fonts])if(o.family.replace(/"/g,'')==='My font')document.fonts.delete(o);document.fonts.add(f);fontFile=c.name;return true}
  const id='gf-'+c.name.replace(/ /g,'-');
  if(!document.getElementById(id))await new Promise(ok=>{const l=document.createElement('link');l.id=id;l.rel='stylesheet';l.href='https://fonts.googleapis.com/css?family='+encodeURIComponent(c.name)+':400,700&display=swap';l.onload=ok;l.onerror=()=>{l.remove();ok()};document.head.append(l)});
  if((await document.fonts.load(`16px "${c.name}"`).catch(()=>[])).length)return true;
  const x=document.createElement('canvas').getContext('2d'),w=f=>{x.font='40px '+f;return x.measureText('mwiRKMlibrary@27').width};
  return ['monospace','serif'].some(g=>w(`"${c.name}",${g}`)!==w(g))};
window.fontFamily=()=>{const f=getPref('font',''),c=getPref('fontCustom',null);return f==='site'?SITE_FONT:f==='custom'?(c?c.kind==='file'?'My font':c.name:''):FONTS.includes(f)?f:''};
window.applyLook=()=>{
  const th=THEMES.find(x=>x.id===getPref('look','valve'))||THEMES[0],e=document.documentElement;
  e.style.cssText=lookVars(th);
  const ff=fontFamily();if(ff){e.style.setProperty('--fd',`"${ff}",Georgia,serif`);e.style.setProperty('--fb',`"${ff}",Georgia,serif`)}e.toggleAttribute('data-font',!!ff);
  e.dataset.look=th.id;e.dataset.tex=getPref('tex','')||th.tex;e.dataset.mach=getPref('mach','')||th.mach;e.dataset.big=getPref('big',false)?1:0;
  const dark=parseInt(th.c.bg.slice(1,3),16)*.3+parseInt(th.c.bg.slice(3,5),16)*.59+parseInt(th.c.bg.slice(5),16)*.11<120;
  e.style.colorScheme=dark&&th.id==='eye'?'dark':'light';
  const m=document.querySelector('meta[name=theme-color]');if(m)m.content=th.c.body;return th};
applyLook();
if(getPref('font','')==='custom')loadCustomFont(getPref('fontCustom',null)).catch(()=>{});
})();
