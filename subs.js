/* Subtitles. Off until the listener turns them on.
   1. If subs/<recording id>.vtt exists (made with tools/make_subtitles.py), it is shown.
   2. Otherwise, if a Drive API key is set, its .vtt file on Google Drive is read (address in subs/drive_files.json, or found in the folders in subs/drive_folders.json).
      It is shown only if subtext.js finds it reads well; good files in other languages go in subs/ after correction.
   3. If not, or where it has gaps, and the recording is in English, and the listener agrees, their own device writes subtitles while the recording plays:
      a small piece of the MP3 is fetched, decoded, and given to a Whisper speech model in subworker.js.
      Tried on Bengali songs, that model writes nonsense, so other languages need a prepared file. */
(()=>{
'use strict';
const{au,h,toast,KEY,clock,cur,mode}=window.RKM,$=i=>document.getElementById(i);
const PIECE=28,AHEAD=150,model='base',driveCache=new Map;
let on=getPref('subs',false),agreed=getPref('subsAuto',false);
let track=null,cues=[],done=[],ready=false,failed='',busy=false,note='',index=null,driveFolders=null,fileIds=null,token=0,active=-1,held=0,took=0,worker=null,wait=null,hdr=null,rough=false,english=false;
const open=()=>$('deck').classList.contains('open');
const lang=t=>getPref('subsLang',{})[t.id]||t.l||(/^(Songs|Cultural Program)$/.test(t.c)?'Bengali':/Ramacharitmanas/.test(t.c)?'Hindi':'English');
const canWrite=t=>english||!rough&&lang(t)==='English';
const cacheKey=t=>`sub:${t.id}:${model}:${english?'fill':lang(t)}`;
const say=s=>{note=s;$('subMsg').textContent=s};

/* ---------- Files ---------- */
const{parse,judge,lines}=window.SubText;
/* One polite retry loop for Google: it refuses for a moment when it is busy. Gives text, '' for not there, or null for no answer. */
async function driveText(id){
  for(const w of[0,1500,4000]){if(w)await new Promise(r=>setTimeout(r,w));
    const r=await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${encodeURIComponent(KEY)}`).catch(()=>null);
    if(r?.ok)return r.text();if(r?.status===404)return''}
  return null}
async function driveFiles(fid){
  if(driveCache.has(fid))return driveCache.get(fid);
  const m=new Map,q=encodeURIComponent(`'${fid}' in parents and trashed=false`),k=encodeURIComponent(KEY);let page='';
  try{
    do{
      const r=await fetch(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name),nextPageToken&pageSize=1000&key=${k}${page?`&pageToken=${encodeURIComponent(page)}`:''}`);
      if(!r.ok)return null;const d=await r.json();
      for(const f of d.files||[])if(f.name?.endsWith('.vtt'))m.set(f.name.slice(0,-4),f.id);
      page=d.nextPageToken||'';
    }while(page);
    driveCache.set(fid,m);return m;
  }catch{return null}}

async function load(){
  const t=cur();if(!t||!on||!open()||t===track&&!failed)return;
  const me=++token;track=t;cues=[];done=[];ready=rough=english=false;failed='';hdr=null;took=0;active=-1;say('');draw();
  index??=await fetch('subs/index.json',{cache:'no-cache'}).then(r=>r.ok?r.json():[]).catch(()=>[]);if(me!==token)return;
  if(index.includes(t.id)){const v=await fetch(`subs/${t.id}.vtt`).then(r=>r.ok?r.text():'').catch(()=>'');if(me!==token)return;if(v){cues=lines(parse(v));ready=cues.length>0}}
  if(!ready&&KEY){
    say('Getting subtitles…');
    fileIds??=await fetch('subs/drive_files.json',{cache:'no-cache'}).then(r=>r.ok?r.json():{}).catch(()=>({}));if(me!==token)return;
    let v=fileIds[t.id]?await driveText(fileIds[t.id]):'';if(me!==token)return;
    if(v===''){   /* made after the list was: look in the collection's folder */
      driveFolders??=await fetch('subs/drive_folders.json',{cache:'no-cache'}).then(r=>r.ok?r.json():{}).catch(()=>({}));if(me!==token)return;
      const fid=driveFolders?.categories?.[t.c],m=fid&&await driveFiles(fid),id=m&&m.get(t.id);if(me!==token)return;
      if(id){v=await driveText(id);if(me!==token)return}}
    say('');
    if(v===null){failed='Google Drive is busy. Wait a minute, then try again.';return draw()}
    const c=v?parse(v):[];if(c.length){const j=judge(c,t.min*60);rough=!j.english;if(j.english){english=true;cues=lines(j.good);done=j.spans.map(s=>[...s]);ready=j.part>.93}}}
  if(!ready&&canWrite(t)){const c=await kv.get(cacheKey(t));if(me!==token)return;if(c&&(!english||c.cues.length>=cues.length)){cues=c.cues;done=c.done}}
  draw();pump()}
function restart(){track=null;token++;load()}

/* ---------- Writing subtitles on this device ---------- */
const covered=x=>{for(const[a,b]of done)if(x>=a-.05&&x<b-.05)return b;return null};
const addDone=(a,b)=>{done.push([a,b]);done.sort((x,y)=>x[0]-y[0]);const o=[];for(const d of done){const l=o[o.length-1];l&&d[0]<=l[1]+.3?l[1]=Math.max(l[1],d[1]):o.push([...d])}done=o};
function ask(msg,move,progress){
  if(!worker){worker=new Worker('subworker.js?v=13',{type:'module'});
    worker.onmessage=e=>{const d=e.data;if(d.type==='load')wait?.progress(d.pct);else if(wait){const w=wait;wait=null;d.type==='text'?w.ok(d):w.no(Error(d.message))}};
    worker.onerror=e=>{const w=wait;wait=null;worker=null;w?.no(Error(e.message||'The subtitle maker did not start'))}}
  return new Promise((ok,no)=>{wait={ok,no,progress};worker.postMessage(msg,move)})}
async function sound(t,from,to,D){
  const url=`https://www.googleapis.com/drive/v3/files/${t.id}?alt=media&key=${encodeURIComponent(KEY)}`,get=async(a,b)=>{const r=await fetch(url,{headers:{Range:`bytes=${a}-${b}`}});if(!r.ok)throw Error('Google Drive answered '+r.status);return r};
  if(!hdr){const r=await get(0,9),size=+((r.headers.get('content-range')||'').split('/')[1])||t.b,d=new Uint8Array(await r.arrayBuffer());
    hdr={size,off:d[0]===73&&d[1]===68&&d[2]===51?10+(d[6]<<21|d[7]<<14|d[8]<<7|d[9]):0}}
  const at=s=>Math.floor(hdr.off+(hdr.size-hdr.off)*Math.min(1,s/D)),buf=await(await get(at(from),Math.min(hdr.size-1,at(to)))).arrayBuffer();
  const a=await new OfflineAudioContext(1,16000,16000).decodeAudioData(buf),out=new Float32Array(a.length);
  for(let c=0;c<a.numberOfChannels;c++){const x=a.getChannelData(c);for(let i=0;i<out.length;i++)out[i]+=x[i]/a.numberOfChannels}return out}
/* Speech models invent text over music and silence: drop tags, loops and repeats */
const tidy=x=>{x=x.replace(/[[(][^\])]*[\])]|[♪♫*]/g,' ').replace(/(.{2,60}?)(?:[\s,.।]*\1){3,}/gu,'$1').replace(/\s+/g,' ').trim();return/[\p{L}\p{N}]/u.test(x)?x:''};
async function pump(){
  if(busy||!on||ready||!agreed||failed||!track||!canWrite(track)||track!==cur()||!open()||mode()!=='audio'||!au.getAttribute('src')||!au.duration)return;
  const t=track,me=token,D=au.duration,now=au.currentTime;let a=now,b;
  while((b=covered(a))!==null)a=b;
  if(a-now>AHEAD||a>D-1)return say('');
  if(a-now<1&&took&&!au.paused)a=Math.min(D-1,a+took*au.playbackRate*.7);   /* slower than the voice: start a little ahead */
  busy=true;const began=performance.now();
  if(a-now<2)say('Listening…');
  try{
    let end=Math.min(D,a+PIECE);const pcm=await sound(t,a,end,D);let p=0;for(let i=0;i<pcm.length;i+=7)p+=pcm[i]**2;
    let got=[];
    if(Math.sqrt(p/(pcm.length/7))>.002){
      const r=await ask({audio:pcm,language:'english',model},[pcm.buffer],pct=>{if(me===token)say(`Getting the speech model ready, ${pct}%`)});
      got=r.chunks.map(c=>({a:a+(c.timestamp[0]||0),b:a+(c.timestamp[1]??PIECE),x:tidy(c.text)}));
      const l=got[got.length-1];if(got.length>1&&end<D&&l.a-a>8&&l.b>=end-1){got.pop();end=l.a}}   /* last line may be cut off: hear it again next time */
    if(me===token){
      got=got.filter((c,i)=>c.x&&!(got[i-1]?.x===c.x&&got[i-2]?.x===c.x));
      cues=[...cues.filter(c=>c.a<a||c.a>=end),...got].sort((x,y)=>x.a-y.a);addDone(a,end);took=(performance.now()-began)/1000;say('');draw();
      kv.set(cacheKey(t),{cues,done}).catch(()=>{})}
  }catch(e){if(me===token){failed=e.message;say('');draw()}}
  busy=false;setTimeout(pump,60)}

/* ---------- Showing them ---------- */
function draw(){
  const box=$('subLines'),t=track;active=-1;if(!t)return;
  $('subLang').hidden=ready||english||rough;$('subLang').value=lang(t);
  if(cues.length){box.replaceChildren(...cues.map(c=>h('button',{cls:'sl',dir:'auto',onclick:()=>{au.currentTime=c.a+.01;held=0}},c.x)));tick();return}
  const words=(...k)=>box.replaceChildren(h('div',{cls:'sp'},...k));
  if(mode()!=='audio')words(h('p',{},'Subtitles need this site’s own player. This recording is playing in Google’s box.'));
  else if(rough)words(h('p',{},'The subtitles made for this one have too many wrong words to show yet.'));
  else if(!canWrite(t))words(h('p',{},`No subtitles are ready for this one. Your device can write them for English talks, but not yet for ${lang(t)}. If this is an English talk, choose English above.`));
  else if(failed)words(h('p',{},`Subtitles stopped. ${failed}`),h('button',{cls:'btn',onclick:restart},'Try again'));
  else if(!agreed)words(h('p',{},`No subtitles are ready for this one. Your device can write them as you listen. It downloads a speech model once (about 80 MB).`),h('button',{cls:'btn',onclick:()=>{agreed=true;setPref('subsAuto',true);draw();pump()}},'Write subtitles'));
  else words(h('p',{},'Subtitles appear here as the recording plays. Expect a few wrong words.'))}
function tick(){
  if(!on||!track||!open())return;const n=au.currentTime+.15,L=$('subLines').children;let i=-1;
  if(cues.length){for(let k=0;k<cues.length&&cues[k].a<=n;k++)i=k;
    if(i!==active&&L.length===cues.length){L[active]?.classList.remove('now');L[active]?.removeAttribute('aria-current');active=i;if(i>=0){L[i].classList.add('now');L[i].setAttribute('aria-current','true')}
      if(Date.now()>held){const b=$('subLines'),e=L[Math.max(0,i)];b.scrollTo({top:e.offsetTop-b.clientHeight/2+e.offsetHeight/2,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})}}}
  pump()}
function ui(){
  const e=document.querySelector('.opts [data-act=subs]');e.lastElementChild.textContent=on?'On':'Off';e.setAttribute('aria-pressed',on);$('subOn').setAttribute('aria-pressed',on);
  $('subs').hidden=!on;$('deck').classList.toggle('sub',on)}
function toggle(){on=!on;setPref('subs',on);ui();if(on)restart();else{token++;track=null}}
for(const ev of['wheel','touchmove','keydown'])$('subLines').addEventListener(ev,()=>held=Date.now()+5000,{passive:true});
$('subLang').onchange=e=>{const t=cur();if(!t)return;setPref('subsLang',{...getPref('subsLang',{}),[t.id]:e.target.value});restart()};
$('subOn').onclick=toggle;
for(const ev of['timeupdate','seeked','loadedmetadata','playing'])au.addEventListener(ev,tick);
au.addEventListener('emptied',()=>setTimeout(()=>{if(on&&open()&&track===cur()&&mode()!=='audio')draw()},50));
window.Subs={track:load,toggle,ui};ui();load();
})();
