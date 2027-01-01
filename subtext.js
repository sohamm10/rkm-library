/* Reads a generated subtitle file and decides what is fit to show.
   Speech models did English talks well, but wrote broken words for most Bengali, Hindi and sung recordings.
   So a file from Google Drive is shown only when it reads as English. A corrected file in subs/ is always shown. */
window.SubText=(()=>{
const sec=s=>s.split(':').reduce((a,x)=>a*60+parseFloat(x.replace(',','.')),0);
const parse=v=>v.replace(/\r/g,'').split(/\n\n+/).map(b=>{const m=/([\d:.,]+)\s*-->\s*([\d:.,]+)[^\n]*\n([\s\S]+)/.exec(b);return m&&{a:sec(m[1]),b:sec(m[2]),x:m[3].replace(/<[^>]+>/g,'').replace(/\n/g,' ').trim()}}).filter(c=>c&&c.x);
const COMMON=new Set('the of and to is in that it a we this you he for not are was be as have with but i they his what there on so by or one from all'.split(' '));
const words=x=>x.toLowerCase().match(/[a-z']+/g)||[];
const loops=x=>{const w=words(x);return w.length>11&&new Set(w).size/w.length<.34};
const isEnglish=x=>{const all=(x.match(/\p{L}/gu)||[]).length,lat=(x.match(/[A-Za-z]/g)||[]).length,w=words(x);return all>0&&lat/all>.9&&w.length>0&&w.filter(k=>COMMON.has(k)).length/w.length>.22};
/* A short text stretched over minutes means the model skipped speech there */
const sound=c=>!/\uFFFD/.test(c.x)&&!loops(c.x)&&!(c.b-c.a>45&&c.x.length/(c.b-c.a)<6)&&/[A-Za-z]{2}/.test(c.x)&&(c.x.match(/[^\x00-\u024F\u1E00-\u1EFF\u2000-\u206F]/g)||[]).length<c.x.length*.1;
function judge(cues,D){
  const chars=cues.reduce((n,c)=>n+c.x.length,0);let good=chars>200&&isEnglish(cues.map(c=>c.x).join(' '))?cues.filter(c=>sound(c)&&(words(c.x).length<10||isEnglish(c.x))):[];
  /* Real talk runs at 7 or more letters a second. Invented text over speech the model did not follow is thinner. */
  const thin=good.length&&good.reduce((n,c)=>n+c.x.length,0)/good.reduce((n,c)=>n+c.b-c.a,0)<7,english=good.length>0&&!thin;if(thin)good=[];
  const spans=[];for(const c of good){const l=spans[spans.length-1];l&&c.a<=l[1]+20?l[1]=Math.max(l[1],c.b):spans.push([c.a,c.b])}
  if(spans[0]?.[0]<20)spans[0][0]=0;
  const held=spans.reduce((n,s)=>n+s[1]-s[0],0),total=D||(cues.length?cues[cues.length-1].b:0);
  return{english,good,spans,part:total?Math.min(1,held/total):0}}
/* Break long blocks into short lines. Times inside a block are shared out by length. */
function lines(cues,max=90){
  const out=[];
  for(const c of cues){
    const bits=[];
    for(let s of c.x.match(/[^.?!।]+[.?!।]+["”’)]*\s*|[^.?!।]+$/g)||[c.x]){
      while(s.trim().length>max){let k=-1;const h=s.slice(0,max);for(const m of h.matchAll(/[,;:]\s/g))if(m.index>max*.4)k=m.index+2;if(k<0)k=h.lastIndexOf(' ')+1;if(k<1)k=max;bits.push(s.slice(0,k));s=s.slice(k)}
      const p=bits[bits.length-1];if(p&&s.trim().length<12&&p.length+s.length<max+12)bits[bits.length-1]+=s;else bits.push(s)}
    const n=bits.reduce((t,b)=>t+b.length,0);let at=c.a;
    for(const b of bits){const e=at+(c.b-c.a)*b.length/n;if(b.trim())out.push({a:at,b:e,x:b.trim()});at=e}}
  return out}
return{parse,judge,lines}})();
