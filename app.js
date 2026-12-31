(()=>{
'use strict';
const $=i=>document.getElementById(i),KEY=(window.DRIVE_API_KEY||'').trim(),au=$('au');

/* ---------- Data: tidy a few labels from the source list ---------- */
const FIXA={'(chorus)':'Chorus','Swami Krikakarananda':'Swami Kripakarananda','Bengali':'','Sanskrit, Hindi':'','Closing Song':'','Kamal Ranjan Sanyal':'Kamalranjan Sanayal'};
const LANGS=['Bengali','English','Hindi','Sanskrit'];
const T=(window.TRACKS||[]).map(t=>{const m=/^(\d+):(\d+)$/.exec(t.d)||[0,0,0];return{...t,a:t.a in FIXA?FIXA[t.a]:t.a,l:LANGS.includes(t.l)?t.l:'',min:+m[1]*60+ +m[2]}});
const BY=new Map(T.map(t=>[t.id,t]));
const count=k=>{const n=new Map;for(const t of T)if(t[k])n.set(t[k],(n.get(t[k])||0)+1);return n};
const CATS=count('c'),ARTS=[...count('a')].sort((x,y)=>x[0].localeCompare(y[0]));

/* ---------- Saved on this device ---------- */
const fav=new Set(getPref('fav',[]));
let recent=getPref('recent',[]).filter(i=>BY.has(i)),pos=getPref('pos',{});

/* ---------- Helpers ---------- */
const num=n=>`<text x="12" y="15.6" text-anchor="middle" font-size="7.5" font-weight="800" font-family="Alegreya Sans,sans-serif" fill="currentColor" stroke="none">${n}</text>`;
const I={down:'<path d="M5 9l7 7 7-7"/>',list:'<path d="M4 6h16M4 12h16M4 18h9M17 15v6l4-3z"/>',b15:'<path d="M8.500 4.300A8.500 8.500 0 1 0 12 3.500H8M10.500 1L8 3.500 10.500 6"/>'+num(15),f30:'<path d="M15.500 4.300A8.500 8.500 0 1 1 12 3.500H16M13.500 1L16 3.500 13.500 6"/>'+num(30),rep:'<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>',rep1:'<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>'+num(1),play:'<path d="M8 5l11.500 7L8 19z" fill="currentColor"/>',pause:'<path d="M6 4h4.500v16H6zM13.500 4H18v16h-4.500z" fill="currentColor"/>',stop:'<path d="M6.500 6.500h11v11h-11z" fill="currentColor"/>',next:'<path d="M6 6l8.500 6L6 18z" fill="currentColor"/><path d="M18 6v12" stroke-width="2.600"/>',prev:'<path d="M18 6l-8.500 6 8.500 6z" fill="currentColor"/><path d="M6 6v12" stroke-width="2.600"/>',back:'<path d="M12 4L2 12l10 8zM22 4L12 12l10 8z" fill="currentColor"/>',fwd:'<path d="M12 4l10 8-10 8zM2 4l10 8-10 8z" fill="currentColor"/>',up:'<path d="M5 15l7-7 7 7"/>',heart:'<path d="M12 20S3.500 14.800 3.500 8.900A4.600 4.600 0 0 1 12 6.500a4.600 4.600 0 0 1 8.500 2.400C20.500 14.800 12 20 12 20z"/>',dots:'<g fill="currentColor" stroke="none"><circle cx="12" cy="5" r="2.200"/><circle cx="12" cy="12" r="2.200"/><circle cx="12" cy="19" r="2.200"/></g>',add:'<path d="M4 6h16M4 12h9M4 18h9M18 11v8M14 15h8"/>',share:'<path d="M12 15V3M7 8l5-5 5 5M5 13v7h14v-7"/>',ext:'<path d="M13 4h7v7M20 4l-9 9M18 14v6H4V6h6"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>',book:'<path d="M5 4h14v16H5zM9 4v16"/>'};
const svg=n=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${I[n]}</svg>`;
function h(tag,props,...kids){const e=document.createElement(tag);for(const[k,v]of Object.entries(props||{})){if(v==null)continue;if(k==='html')e.innerHTML=v;else if(k.startsWith('on'))e[k]=v;else e.setAttribute(k==='cls'?'class':k,v)}e.append(...kids.filter(x=>x!=null&&x!==false));return e}
const dur=m=>m<1?'under 1 min':m<60?m+'\u00a0min':Math.floor(m/60)+'\u00a0h'+(m%60?'\u00a0'+m%60+'\u00a0min':'');
const clock=s=>{s=Math.max(0,Math.floor(s||0));const H=Math.floor(s/3600),M=Math.floor(s%3600/60),S=String(s%60).padStart(2,'0');return H?`${H}:${String(M).padStart(2,'0')}:${S}`:`${M}:${S}`};
let here='';
const by=t=>t.a||t.c,sub=t=>[t.a!==here&&t.a,t.c!==here&&t.c,t.l,dur(t.min)].filter(Boolean).join(', ');
const plural=(n,w='recording')=>`${n} ${w}${n===1?'':'s'}`;
let toastT;const toast=m=>{$('toast').textContent=m;$('toast').classList.add('show');clearTimeout(toastT);toastT=setTimeout(()=>$('toast').classList.remove('show'),2400)};
const frac=t=>{const p=pos[t.id];return p&&p.d?p.t/p.d:0};
const go=r=>{location.hash===r?route():location.hash=r};

/* ---------- Track rows ---------- */
function row(t,list){
  const li=h('li',{'data-id':t.id}),f=frac(t);
  const heart=h('button',{cls:'ic','aria-label':'Save '+t.t,'aria-pressed':fav.has(t.id),html:svg('heart'),onclick:()=>{toggleFav(t);heart.setAttribute('aria-pressed',fav.has(t.id))}});
  li.append(h('button',{cls:'tk',onclick:()=>cur===t&&(loaded()||mode==='drive')?toggle():playFrom(t,list)},
    h('span',{cls:'pi',html:svg('play')}),h('span',{cls:'tx'},h('b',{},t.t),h('small',{},sub(t)),f>.01&&f<.98?h('span',{cls:'pg'},h('i',{style:`width:${f*100}%`})):null)),
    heart,h('button',{cls:'ic','aria-label':'More for '+t.t,html:svg('dots'),onclick:()=>menu(t)}));
  return li}
function mark(){for(const li of document.querySelectorAll('.sheet li')){const on=!!cur&&li.dataset.id===cur.id,pl=on&&playing();if(li.classList.contains('on')===on&&li.dataset.pl===String(pl))continue;li.classList.toggle('on',on);li.dataset.pl=pl;li.querySelector('.pi').innerHTML=svg(pl?'pause':'play')}}
function toggleFav(t){fav.has(t.id)?fav.delete(t.id):fav.add(t.id);setPref('fav',[...fav]);toast(fav.has(t.id)?'Saved':'Removed from Saved');for(const li of document.querySelectorAll('.sheet li'))if(li.dataset.id===t.id)li.querySelector('.ic').setAttribute('aria-pressed',fav.has(t.id));if(cur)ui()}
let io;
function listInto(box,list){
  io?.disconnect();const ul=h('ul',{cls:'sheet'}),end=h('div',{id:'more'});let n=0;
  const add=()=>{ul.append(...list.slice(n,n+=50).map(t=>row(t,list)));mark();if(n>=list.length)io.disconnect()};
  io=new IntersectionObserver(e=>e[0].isIntersecting&&add(),{rootMargin:'900px'});
  box.append(ul,end);add();if(n<list.length)io.observe(end)}
function menu(t){
  $('mh').textContent=t.t;const x=(ic,label,fn)=>h('button',{onclick:()=>{$('menu').close();fn()}},h('span',{html:svg(ic),style:'display:contents'}),label);
  $('mitems').replaceChildren(...[x('play','Play now',()=>playFrom(t,[t])),
    x('add','Play next',()=>{if(!cur)return playFrom(t,[t]);queue=queue.filter((q,i)=>q!==t||i<=qi);qi=queue.indexOf(cur);queue.splice(qi+1,0,t);toast('Added to Up next')}),
    x('heart',fav.has(t.id)?'Remove from Saved':'Save',()=>{toggleFav(t);route(true)}),
    t.a&&x('user','More from '+t.a,()=>go('#speaker/'+encodeURIComponent(t.a))),
    x('book','All in '+t.c,()=>go('#collection/'+encodeURIComponent(t.c))),
    x('share','Share a link',()=>share(t)),
    h('a',{href:`https://drive.google.com/file/d/${t.id}/view`,target:'_blank',rel:'noopener'},h('span',{html:svg('ext'),style:'display:contents'}),'Open or download from Drive')].filter(Boolean));
  $('menu').showModal()}
async function share(t){const url=location.origin+location.pathname+'#play/'+t.id;
  try{if(navigator.share)await navigator.share({title:t.t,url});else{await navigator.clipboard.writeText(url);toast('Link copied')}}catch(e){if(e.name!=='AbortError')toast('Copy this from the address bar: '+url)}}

/* ---------- Pages ---------- */
const main=$('main');
const head=(t,s)=>h('div',{cls:'ph'},h('h1',{},t),s?h('p',{},s):null);
const sec=(title,link,...k)=>h('section',{cls:'sec'},h('div',{cls:'sh'},h('h2',{},title),link||null),...k);
const spine=([c,n])=>{const m=T.reduce((s,t)=>s+(t.c===c?t.min:0),0);return h('a',{cls:'spine',href:'#collection/'+encodeURIComponent(c)},h('b',{},c),h('small',{},plural(n)+(m>=60?`, ${Math.round(m/60)} hours`:'')))};
function home(){
  const day=Math.floor((Date.now()-new Date().getTimezoneOffset()*6e4)/864e5),pool=T.filter(t=>t.a&&t.min>=4),today=pool[(day*7919)%pool.length];
  const art=h('div',{'aria-hidden':'true',id:'heroArt'});drawMachine(art,document.documentElement.dataset.mach,today.t);
  main.append(h('p',{cls:'where'},h('b',{},'RKM Library'),' '+T.length+' talks, chants and songs'));
  main.append(h('section',{cls:'hero'},art,h('div',{},h('h1',{},today.t),h('p',{cls:'lead'},`Today’s pick: ${sub(today)}`),
    h('div',{cls:'acts'},h('button',{cls:'btn',onclick:()=>playFrom(today,[today,...T.filter(t=>t.c===today.c&&t!==today)])},'Play today’s pick'),h('button',{cls:'btn alt',onclick:()=>{const s=mix(T);playFrom(s[0],s)}},'Surprise me')))));
  const cont=recent.map(i=>BY.get(i)).filter(t=>{const f=frac(t);return f>.01&&f<.98}).slice(0,3),rec=recent.slice(0,3).map(i=>BY.get(i));
  const l=cont.length?cont:rec;if(l.length){const b=sec(cont.length?'Continue listening':'Played recently',h('a',{href:'#recent'},'See all'));listInto(b,l);main.append(b)}
  main.append(sec('How long do you have?',null,h('div',{cls:'chips'},...[['5','Up to 5 min'],['15','5 to 15 min'],['45','15 to 45 min'],['99','Over 45 min']].map(([k,n])=>h('button',{cls:'chip',onclick:()=>{F.d=k;go('#all')}},n)))));
  main.append(sec('Collections',h('a',{href:'#collections'},'See all'),h('div',{cls:'spines'},...[...CATS].sort((a,b)=>b[1]-a[1]).slice(0,8).map(spine))));
}
const F={l:'',d:'',s:'',c:''};
const inLen=(m,k)=>!k||(k==='5'?m<=5:k==='15'?m>5&&m<=15:k==='45'?m>15&&m<=45:m>45);
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const HAY=new Map(T.map(t=>[t.id,norm([t.t,t.a,t.c,t.l].join(' '))]));
function browse(title,base,{cat,empty}={}){
  main.append(head(title));const out=h('div'),info=h('p',{role:'status',style:'flex:1;min-width:8em'});let list=[];
  const sel=(k,label,opts)=>{const s=h('select',{'aria-label':label,onchange:e=>{F[k]=e.target.value;draw()}},...opts.map(([v,n])=>h('option',{value:v},n)));s.value=F[k];return s};
  const fs=h('div',{cls:'filters'},cat&&sel('c','Collection',[['','All collections'],...[...CATS].map(([c,n])=>[c,`${c} (${n})`])]),sel('l','Language',[['','Any language'],...LANGS.map(l=>[l,l])]),sel('d','Length',[['','Any length'],['5','Up to 5 min'],['15','5 to 15 min'],['45','15 to 45 min'],['99','Over 45 min']]),sel('s','Sort',[['','Library order'],['az','Title A to Z'],['short','Shortest first'],['long','Longest first']]));
  const clear=h('button',{cls:'chip',onclick:()=>{F.l=F.d=F.s=F.c='';$('q').value='';fs.querySelectorAll('select').forEach(s=>s.value='');draw()}},'Clear filters');
  const acts=h('div',{cls:'tools'},info,clear,h('button',{cls:'btn',onclick:()=>list[0]&&playFrom(list[0],list)},'Play all'),h('button',{cls:'btn alt',onclick:()=>{const m=mix(list);m[0]&&playFrom(m[0],m)}},'Shuffle'));
  function draw(){
    const w=norm($('q').value).split(/\s+/).filter(Boolean),src=base();
    list=src.filter(t=>(!cat||!F.c||t.c===F.c)&&(!F.l||t.l===F.l)&&inLen(t.min,F.d)&&w.every(x=>HAY.get(t.id).includes(x)));
    if(F.s)list=[...list].sort(F.s==='az'?(a,b)=>a.t.localeCompare(b.t,undefined,{numeric:true}):F.s==='short'?(a,b)=>a.min-b.min:(a,b)=>b.min-a.min);
    const m=list.reduce((s,t)=>s+t.min,0);info.textContent=plural(list.length)+(m?', '+(m>=120?Math.round(m/60)+' hours':dur(m)):'');
    clear.hidden=!(w.length||F.l||F.d||F.s||(cat&&F.c));acts.querySelectorAll('.btn').forEach(b=>b.hidden=!list.length);out.replaceChildren();
    if(list.length)listInto(out,list);else out.append(h('div',{cls:'empty'},h('p',{},src.length?'Nothing matches. Try fewer words or clear the filters.':empty)))}
  redraw=draw;main.append(fs,acts,out);draw()}
let redraw=null,last='';
function route(keep){
  const y=scrollY,[p,arg]=location.hash.slice(1).split('/'),v=arg?(()=>{try{return decodeURIComponent(arg)}catch{return''}})():'';
  if(p==='play'&&BY.has(v)){const t=BY.get(v);history.replaceState(null,'','#home');cue(t);openDeck()}
  const page=['all','collections','collection','speakers','speaker','saved','recent'].includes(p)?p:'home',id=page+'/'+v;
  if(id!==last&&page!=='all'){$('q').value='';F.l=F.d=F.s=F.c=''}
  redraw=null;here=v;io?.disconnect();main.replaceChildren();
  if(page==='home')home();
  else if(page==='all')browse('All recordings',()=>T,{cat:1});
  else if(page==='collection')browse(v,()=>T.filter(t=>t.c===v),{empty:'This collection is empty.'});
  else if(page==='speaker')browse(v,()=>T.filter(t=>t.a===v),{empty:'No recordings under this name.'});
  else if(page==='saved')browse('Saved',()=>T.filter(t=>fav.has(t.id)),{empty:'Nothing saved yet. Tap the heart beside any recording to keep it here.'});
  else if(page==='recent')browse('Recent',()=>recent.map(i=>BY.get(i)),{empty:'Recordings you play will appear here.'});
  else if(page==='collections')main.append(head('Collections',`${CATS.size} collections, ${T.length} recordings`),h('div',{cls:'spines'},...[...CATS].sort((a,b)=>a[0].localeCompare(b[0])).map(spine)));
  else main.append(head('Speakers and singers',plural(ARTS.length,'name')),h('div',{cls:'az'},...ARTS.map(([a,n])=>h('a',{href:'#speaker/'+encodeURIComponent(a)},a,h('span',{},n)))));
  const tab={collection:'collections',speaker:'speakers'}[page]||page;
  for(const a of $('tabs').children){const on=a.getAttribute('href')==='#'+tab;on?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current');if(on)$('tabs').scrollLeft=a.offsetLeft-$('tabs').offsetLeft-($('tabs').clientWidth-a.offsetWidth)/2}
  document.title=(page==='home'?'':(v||{all:'All recordings',collections:'Collections',speakers:'Speakers',saved:'Saved',recent:'Recent'}[page])+' | ')+'RKM Library';
  scrollTo(0,keep===true||id===last?y:0);last=id;ui()}
addEventListener('hashchange',()=>route());
let qT;$('q').oninput=()=>{clearTimeout(qT);qT=setTimeout(()=>{if(redraw){redraw();const m=main.getBoundingClientRect().top;if(m<0)scrollTo(0,0)}else if($('q').value.trim())go('#all')},140)};
$('q').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};

/* ---------- Player ----------
   With a Drive API key: our own audio player.
   Without one, or if Google refuses a file: Google's embedded player. */
let cur=null,queue=[],qi=-1,mode='',shuffle=false,repeat=getPref('repeat',0),rate=getPref('rate',1),frame=null,seeking=false,sleep=0,sleepEnd=false,sleepT=0,playId=0;
const busy=on=>{for(const e of document.querySelectorAll('.big,.bb.play'))e.classList.toggle('busy',!!on)};
const loaded=()=>mode==='drive'?!!frame:!!au.getAttribute('src');
const playing=()=>mode==='audio'&&!au.paused&&!au.ended;
const mix=a=>{a=[...a];for(let i=a.length;i>1;){const j=Math.floor(Math.random()*i--);[a[i],a[j]]=[a[j],a[i]]}return a};
function playFrom(t,list){queue=[...list];qi=queue.indexOf(t);start(t);if(mode==='drive')openDeck()}
function cue(t){queue=[t,...T.filter(x=>x.c===t.c&&x!==t)];qi=0;halt();setTrack(t)}
function setTrack(t){cur=t;mode=KEY?'audio':'drive';$('bar').hidden=false;$('barT').textContent=$('dT').textContent=t.t;$('barS').textContent=by(t);$('dS').textContent=[t.a||'Advaita Ashrama',t.l].filter(Boolean).join(', ');$('dFrom').textContent=t.c;
  $('msg').textContent=$('gmsg').textContent='';for(const b of [$('art'),$('barArt')])drawMachine(b,document.documentElement.dataset.mach,t.t);mark();media();ui()}
function halt(){playId++;busy(0);savePos();au.pause();if(au.getAttribute('src')){au.removeAttribute('src');au.load()}frame?.remove();frame=null}
function start(t){
  halt();setTrack(t);recent=[t.id,...recent.filter(i=>i!==t.id)].slice(0,60);setPref('recent',recent);
  if(mode==='audio'){const me=playId;au.src=`https://www.googleapis.com/drive/v3/files/${t.id}?alt=media&key=${encodeURIComponent(KEY)}`;au.playbackRate=au.defaultPlaybackRate=rate;
    const p=pos[t.id],f=frac(t);if(p&&f>.01&&f<.98)au.addEventListener('loadedmetadata',()=>{if(me===playId){au.currentTime=p.t;toast('Resumed at '+clock(p.t))}},{once:true});
    $('msg').textContent='Tuning in…';busy(1);au.play().catch(e=>{if(e.name==='NotAllowedError'){busy(0);$('msg').textContent='Press Play'}})}
  else embed(t);ui()}
function embed(t){mode='drive';frame=h('iframe',{src:`https://drive.google.com/file/d/${t.id}/preview`,title:'Google Drive player: '+t.t,allow:'autoplay; encrypted-media'});$('gbox').replaceChildren(frame);$('gmsg').textContent='When it loads, press play inside the box. Its line shows progress.'}
function toggle(){if(!cur)return;if(!loaded())return start(cur),mode==='drive'&&openDeck();if(mode==='drive')return openDeck();au.paused?au.play().catch(()=>{}):au.pause()}
function stop(){if(!cur)return;halt();if(cur&&mode==='audio'){delete pos[cur.id];setPref('pos',pos)}$('msg').textContent=$('gmsg').textContent='Stopped';mode=KEY?'audio':'drive';ui()}
function step(d,auto){
  if(!cur||!queue.length)return;if(d<0&&mode==='audio'&&au.currentTime>5){au.currentTime=0;return}
  let j=qi+d;if(shuffle&&d>0&&queue.length>1)do j=Math.floor(Math.random()*queue.length);while(j===qi);
  if(j>=queue.length){if(repeat===1)j=0;else{if(!auto)toast('End of the list');return auto?stop():0}}
  if(j<0)return toast('Start of the list');qi=j;start(queue[j])}
function skip(s){if(mode==='audio'&&au.duration)au.currentTime=Math.min(au.duration-.5,Math.max(0,au.currentTime+s))}
let savedAt=0;
function savePos(){if(mode==='audio'&&cur&&au.duration>0&&au.currentTime>5){pos[cur.id]={t:Math.floor(au.currentTime),d:Math.floor(au.duration)};const k=Object.keys(pos);if(k.length>200)delete pos[k[0]];setPref('pos',pos)}}
const deckCss=(k,v)=>$('dialbox').style.setProperty(k,v);
function progress(){const D=au.duration||(cur?cur.min*60:0),c=au.currentTime||0,p=D?Math.min(1,c/D):0;
  if(!seeking){$('seek').value=p*1000;$('tNow').textContent=clock(c);$('tEnd').textContent=au.duration&&c?'-'+clock(D-c):clock(D);deckCss('--p',p)}
  let bf=0;try{for(let i=0;i<au.buffered.length;i++)if(au.buffered.start(i)<=c+1)bf=Math.max(bf,au.buffered.end(i))}catch{}deckCss('--b',D?Math.min(1,bf/D):0);
  $('seek').setAttribute('aria-valuetext',`${clock(c)} of ${clock(D)}`);$('barTime').textContent=mode==='audio'?`${clock(c)} / ${clock(D)}`:'';
  $('barp').firstElementChild.style.width=(mode==='audio'?p*100:0)+'%';moveMachine($('art'),p);moveMachine($('barArt'),p)}
au.ontimeupdate=()=>{progress();if(Date.now()-savedAt>5000){savedAt=Date.now();savePos()}};
au.onplaying=()=>{busy(0);$('msg').textContent='';ui()};au.onpause=()=>{savePos();ui()};au.onplay=()=>ui();au.onwaiting=()=>{if(!au.paused){busy(1);$('msg').textContent='Tuning in…'}};au.oncanplay=()=>busy(0);au.onprogress=()=>progress();au.onloadedmetadata=()=>progress();
au.onended=()=>{delete pos[cur.id];setPref('pos',pos);if(sleepEnd){setSleep(0);return stop()}if(repeat===2){au.currentTime=0;return au.play()}step(1,true)};
au.onerror=()=>{if(!cur||!au.getAttribute('src'))return;if(!navigator.onLine){busy(0);$('msg').textContent='You are offline';au.removeAttribute('src');return ui()}
  busy(0);au.removeAttribute('src');embed(cur);$('gmsg').textContent='Google did not allow direct play for this one. Press play inside the box.';why(cur);openDeck();ui()};
/* Ask Google why it refused, and show its reason code */
async function why(t){let c='';try{const r=await fetch(`https://www.googleapis.com/drive/v3/files/${t.id}?alt=media&key=${encodeURIComponent(KEY)}`,{headers:{Range:'bytes=0-99'}});
    if(r.ok)c='file reachable, '+r.status+' '+(r.headers.get('content-type')||'');else{const j=await r.json().catch(()=>null),e=j&&j.error;c=r.status+' '+((e&&(e.details||[]).map(d=>d.reason).filter(Boolean)[0])||(e&&e.errors&&e.errors[0]&&e.errors[0].reason)||'')}}catch(e){c='no answer from Google'}
  if(cur===t&&frame)$('gmsg').textContent+=` (Reason: ${c.trim()})`}
$('seek').oninput=()=>{const D=au.duration||0,p=$('seek').value/1000;seeking=true;deckCss('--p',p);$('bub').textContent=$('tNow').textContent=clock(p*D);$('tEnd').textContent='-'+clock(D-p*D);$('dialbox').classList.add('scrub')};
$('seek').onchange=()=>{if(au.duration)au.currentTime=$('seek').value/1000*au.duration;seeking=false;$('dialbox').classList.remove('scrub');progress()};
$('barp').onclick=e=>{if(mode==='audio'&&au.duration)au.currentTime=e.clientX/innerWidth*au.duration};
addEventListener('pagehide',savePos);

function setSleep(m){clearTimeout(sleepT);sleep=m;sleepEnd=m===-1;if(m>0)sleepT=setTimeout(()=>{savePos();if(mode==='audio')au.pause();else stop();sleep=0;toast('Sleep timer finished');ui()},m*6e4)}
const RATES=[1,1.25,1.5,1.75,.75],SLEEPS=[0,15,30,60,-1];
const cyc=(a,v)=>a[(a.indexOf(v)+1)%a.length];
const ACT={play:()=>mode==='drive'&&loaded()&&$('deck').classList.contains('open')?start(cur):toggle(),stop,prev:()=>step(-1),next:()=>step(1),back:()=>skip(-15),fwd:()=>skip(30),
  repeat:()=>{repeat=(repeat+1)%3;setPref('repeat',repeat);ui()},shuffle:()=>{shuffle=!shuffle;ui()},share:()=>cur&&share(cur),
  rate:()=>{rate=cyc(RATES,rate);au.playbackRate=au.defaultPlaybackRate=rate;setPref('rate',rate);ui()},sleep:()=>{setSleep(cyc(mode==='audio'?SLEEPS:SLEEPS.slice(0,4),sleep));ui()}};
for(const e of document.querySelectorAll('[data-act]')){const a=e.dataset.act,ic={stop:'stop',prev:'prev',next:'next',back:'b15',fwd:'f30'}[a];e.onclick=()=>ACT[a]();if(ic)(e.querySelector('i')||e).innerHTML=svg(ic)}
$('deckClose').innerHTML=svg('down');$('queueBtn').innerHTML=svg('list');$('dFav').innerHTML=svg('heart');$('dFav').onclick=()=>cur&&toggleFav(cur);
function ui(){
  const A=mode==='audio',P=playing(),L=cur&&loaded(),live=A?P:L,q=x=>document.querySelector(x);
  for(const e of [$('art'),$('barArt'),$('heroArt')])if(e){e.classList.toggle('playing',!!live&&e.id!=='heroArt');e.classList.toggle('live',!!L)}
  const set=(e,ic,l)=>{if(e.dataset.ic!==ic){e.dataset.ic=ic;e.innerHTML=svg(ic)}e.setAttribute('aria-label',l)};
  set(q('.bb.play'),A?(P?'pause':'play'):L?'up':'play',A?(P?'Pause':'Play'):L?'Show player':'Play');set(q('.big'),P?'pause':'play',P?'Pause':A||!L?'Play':'Reload');
  $('deck').classList.toggle('lit',!!live);$('deck').classList.toggle('g',!A);$('gbox').hidden=!frame;$('dialbox').hidden=!A;$('gmsg').hidden=A;
  const opt=(a,v,on)=>{const e=q(`.opts [data-act=${a}]`);e.lastElementChild.textContent=v;e.setAttribute('aria-pressed',!!on);return e};
  opt('rate',rate+'×',rate!==1).hidden=!A;opt('sleep',sleep===-1?'At end':sleep?sleep+' min':'Off',sleep);opt('shuffle',shuffle?'On':'Off',shuffle);
  const rp=q('.trans [data-act=repeat]');rp.style.visibility=A?'':'hidden';rp.setAttribute('aria-pressed',!!repeat);rp.firstElementChild.innerHTML=svg(repeat===2?'rep1':'rep');rp.lastElementChild.textContent=['Repeat','Repeat all','Repeat one'][repeat];
  $('dFav').setAttribute('aria-pressed',!!cur&&fav.has(cur.id));$('dFav').setAttribute('aria-label',cur&&fav.has(cur.id)?'Remove from Saved':'Save');
  if('mediaSession'in navigator)navigator.mediaSession.playbackState=P?'playing':'paused';mark();progress()}
function media(){if(!('mediaSession'in navigator)||!KEY)return;const m=navigator.mediaSession;m.metadata=new MediaMetadata({title:cur.t,artist:cur.a||'Advaita Ashrama',album:cur.c});
  for(const[a,f]of Object.entries({play:toggle,pause:toggle,stop,previoustrack:()=>step(-1),nexttrack:()=>step(1),seekbackward:()=>skip(-15),seekforward:()=>skip(30),seekto:e=>{au.currentTime=e.seekTime}}))try{m.setActionHandler(a,f)}catch{}}

/* ---------- Full player sheet ---------- */
let opener;
function openDeck(){if($('deck').classList.contains('open'))return;opener=document.activeElement;$('deck').inert=false;$('deck').classList.add('open');document.body.classList.add('locked');for(const e of [$('top'),main,$('bar')])e.inert=true;$('deckClose').focus({preventScroll:true})}
function closeDeck(){$('deck').classList.remove('open');$('deck').inert=true;document.body.classList.remove('locked');for(const e of [$('top'),main,$('bar')])e.inert=false;opener?.isConnected&&opener.focus({preventScroll:true})}
$('barOpen').onclick=openDeck;$('deckClose').onclick=closeDeck;
{let y0=null;for(const e of [$('art'),document.querySelector('.deckhead')]){e.addEventListener('touchstart',v=>{y0=$('deck').scrollTop<5?v.touches[0].clientY:null},{passive:true});e.addEventListener('touchend',v=>{if(y0!==null&&v.changedTouches[0].clientY-y0>70)closeDeck();y0=null})}}
$('queueBtn').onclick=()=>{const n=queue.slice(qi+1,qi+41);$('qlist').replaceChildren(...(n.length?n.map((t,i)=>h('li',{},h('button',{onclick:()=>{qi=qi+1+i;$('queue').close();start(t)}},t.t,h('small',{},sub(t))))):[h('li',{},'Nothing after this one.')]));$('queue').showModal()};
addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]')||e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==='Escape'&&$('deck').classList.contains('open'))return closeDeck();
  if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
  if(e.key==='/'){e.preventDefault();closeDeck();$('q').focus()}else if(e.key===' '&&!/BUTTON|A/.test(e.target.tagName)&&cur){e.preventDefault();toggle()}else if(e.key==='ArrowRight')skip(30);else if(e.key==='ArrowLeft')skip(-15)});

/* ---------- Themes ---------- */
function look(){applyLook();const e=document.documentElement;
  for(const b of $('themes').children)b.setAttribute('aria-pressed',b.dataset.look===e.dataset.look);
  for(const b of $('texs').children)b.setAttribute('aria-pressed',b.dataset.k===getPref('tex',''));
  for(const b of $('machs').children)b.setAttribute('aria-pressed',b.dataset.k===getPref('mach',''));
  $('big').setAttribute('aria-pressed',!!getPref('big',false));
  if(cur)for(const b of [$('art'),$('barArt')])drawMachine(b,e.dataset.mach,cur.t);if($('heroArt'))drawMachine($('heroArt'),e.dataset.mach,main.querySelector('h1').textContent);ui()}
function buildLook(){
  $('themes').append(...THEMES.map(t=>{const m=h('div',{cls:'m'}),b=h('button',{cls:'tc','data-look':t.id,'data-tex':t.tex,style:lookVars(t),onclick:()=>{setPref('look',t.id);setPref('tex','');setPref('mach','');look()}},m,h('span',{cls:'n'},h('b',{},t.name),h('small',{},t.note)));drawMachine(m,t.mach,t.name);return b}));
  $('texs').append(...[['','Match theme'],...TEXTURES].map(([k,n])=>h('button',{cls:'chip','data-k':k,onclick:()=>{setPref('tex',k);look()}},k&&k!=='plain'?h('i',{'data-tex':k}):null,n)));
  $('machs').append(...[['','Match theme'],...MACHINES].map(([k,n])=>h('button',{cls:'chip','data-k':k,onclick:()=>{setPref('mach',k);look()}},n)))}
$('big').onclick=()=>{setPref('big',!getPref('big',false));look()};
$('lookBtn').onclick=()=>{if(!$('themes').children.length)buildLook();look();$('look').showModal()};
for(const d of document.querySelectorAll('dialog'))d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-x]'))d.close()});

route();
})();
