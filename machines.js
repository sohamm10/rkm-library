/* Drawn players. setProgress(0..1) moves the needle, tonearm or tape. */
(()=>{
const spokes=(n,r0,r1,w,c)=>Array.from({length:n},(_,i)=>`<path d="M0 ${-r0}V${-r1}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" transform="rotate(${i*360/n})"/>`).join('');
const shade='<linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".25" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".38"/></linearGradient>';
const knob=(x,y,r)=>`<g transform="translate(${x} ${y})"><circle r="${r+3}" fill="#000" opacity=".3" cy="2"/><circle r="${r}" fill="var(--metal)"/><circle r="${r}" fill="url(#sh)"/><circle r="${r*.62}" fill="var(--body)"/><path d="M0 ${-r*.2}V${-r*.85}" stroke="var(--lampink)" stroke-width="2.5" stroke-linecap="round" transform="rotate(35)"/></g>`;
const M={
radio(){
 const ticks=Array.from({length:41},(_,i)=>`<path d="M${48+i*6} 118v${i%5?5:10}" stroke="var(--lampink)" stroke-width="${i%5?1:1.8}"/>`).join('');
 const slats=Array.from({length:15},(_,i)=>`<path d="M${50+i*11} 30V84" stroke="#000" stroke-opacity=".32" stroke-width="5" stroke-linecap="round"/>`).join('');
 return `<svg viewBox="0 0 336 206"><defs>${shade}<radialGradient id="gl"><stop offset="0" stop-color="#fff" stop-opacity=".65"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
 <path d="M54 192h24v12H54zM258 192h24v12h-24z" fill="#000" opacity=".55"/><rect x="8" y="4" width="320" height="192" rx="30" fill="var(--body)"/><rect x="8" y="4" width="320" height="192" rx="30" fill="url(#sh)"/>
 <rect x="16" y="12" width="304" height="176" rx="23" fill="none" stroke="var(--metal)" stroke-width="2.5"/>
 <rect x="34" y="22" width="190" height="70" rx="10" fill="var(--metal)" opacity=".55"/>${slats}
 <g transform="translate(270 57)"><circle r="32" fill="var(--metal)"/><circle r="27" fill="#0b1a12"/><g class="eye"><path d="M0 0L-15-21A26 26 0 1 0 15-21z" fill="#56e68c"/></g><circle r="8" fill="#0b1a12"/></g>
 <rect x="30" y="102" width="276" height="42" rx="7" fill="var(--metal)"/><rect x="34" y="106" width="268" height="34" rx="4" fill="var(--lamp)"/><ellipse class="glow" cx="168" cy="123" rx="130" ry="26" fill="url(#gl)"/>${ticks}
 <g class="ndl"><path d="M48 106v34" stroke="var(--needle)" stroke-width="3"/></g>${knob(64,168,14)}${knob(272,168,14)}<path d="M112 168h112" stroke="var(--metal)" stroke-width="2"/><circle cx="168" cy="168" r="5" fill="var(--metal)"/></svg>`},
gramophone(){
 const gr=[74,68,62,56,50,44,38].map(r=>`<circle r="${r}" fill="none" stroke="#fff" stroke-opacity=".1"/>`).join('');
 return `<svg viewBox="0 0 336 206"><defs>${shade}</defs><rect x="28" y="8" width="280" height="190" rx="12" fill="var(--body)"/><rect x="28" y="8" width="280" height="190" rx="12" fill="url(#sh)"/><rect x="36" y="16" width="264" height="174" rx="7" fill="none" stroke="var(--metal)" stroke-width="2"/>
 <g transform="translate(136 103)"><circle r="84" fill="#000" opacity=".35" cy="3"/><g class="spin"><circle r="81" fill="#141210"/>${gr}<path d="M0 0L-24-76A80 80 0 0 1 24-76zM0 0L24 76A80 80 0 0 1-24 76z" fill="#fff" opacity=".08"/><circle r="29" fill="var(--accent)"/><circle r="29" fill="none" stroke="var(--lamp)" stroke-width="1.5"/><path d="M-17-9H17M-12 11H12" stroke="var(--lamp)" stroke-width="2.4" stroke-linecap="round"/><path d="M-20 0H-8M8 0H20" stroke="var(--lamp)" stroke-width="1.4"/><circle r="3" fill="var(--metal)"/></g></g>
 <g transform="translate(266 48)"><circle r="21" fill="var(--metal)"/><circle r="21" fill="url(#sh)"/><g class="arm"><path d="M0-26V92L-12 118" fill="none" stroke="var(--metal)" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"/><path d="M0-26V92L-12 118" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="2" stroke-linejoin="round"/><rect x="-22" y="108" width="17" height="25" rx="4" fill="var(--lampink)" transform="rotate(26 -13 120)"/><rect x="-9" y="-38" width="18" height="19" rx="4" fill="var(--lampink)"/></g><circle r="7" fill="var(--body)"/></g>${knob(272,172,8)}</svg>`},
cassette(){
 const hub=(x,c)=>`<g transform="translate(${x} 108)"><circle class="${c}" r="40" fill="#2a1a12"/><circle r="17" fill="#f4f1e8"/><g class="spin">${spokes(6,9,15,4,'#26201a')}</g><circle r="6.500" fill="#26201a"/></g>`;
 return `<svg viewBox="0 0 336 206"><defs>${shade}<clipPath id="win"><rect x="104" y="86" width="128" height="44" rx="8"/></clipPath></defs><rect x="14" y="4" width="308" height="196" rx="14" fill="var(--body)"/><rect x="14" y="4" width="308" height="196" rx="14" fill="url(#sh)"/>
 <rect x="32" y="20" width="272" height="124" rx="8" fill="var(--card)"/><path d="M32 70h272v10H32z" fill="var(--accent)"/><path d="M32 80h272v7H32z" fill="var(--lamp)"/><path d="M32 87h272v50H32z" fill="var(--needle)" opacity=".85"/>
 <path d="M46 60H290" stroke="var(--cmute)" stroke-opacity=".5"/><text x="46" y="52" class="lab" font-size="19" fill="var(--cink)"></text>
 <rect x="66" y="82" width="204" height="52" rx="26" fill="var(--body)"/><g clip-path="url(#win)"><rect x="104" y="86" width="128" height="44" fill="#6d6156"/><circle class="tl" cx="106" cy="108" r="40" fill="#2a1a12"/><circle class="tr" cx="230" cy="108" r="40" fill="#2a1a12"/></g>
 ${[106,230].map(x=>`<g transform="translate(${x} 108)"><circle r="17" fill="#f4f1e8"/><g class="spin">${spokes(6,9,15,4,'#26201a')}</g><circle r="7" fill="#26201a"/></g>`).join('')}
 <path d="M78 200L92 160H244L258 200z" fill="#000" opacity=".3"/><g fill="var(--metal)"><circle cx="112" cy="182" r="5"/><circle cx="224" cy="182" r="5"/><circle cx="26" cy="16" r="3"/><circle cx="310" cy="16" r="3"/><circle cx="26" cy="188" r="3"/><circle cx="310" cy="188" r="3"/></g></svg>`},
reel(){
 const reel=(x,c)=>`<g transform="translate(${x} 78)"><circle r="66" fill="#000" opacity=".3" cy="3"/><circle class="${c}" r="52" fill="#3b2417"/><g class="spin"><path fill-rule="evenodd" fill="var(--metal)" d="M0-64A64 64 0 1 1 0 64A64 64 0 1 1 0-64ZM0-52A16 16 0 1 0 0-20A16 16 0 1 0 0-52ZM31.200 2A16 16 0 1 0 31.200 34A16 16 0 1 0 31.200 2ZM-31.200 2A16 16 0 1 0-31.200 34A16 16 0 1 0-31.200 2Z"/><circle r="12" fill="var(--body)"/>${spokes(3,3,10,3.5,'var(--metal)')}</g></g>`;
 return `<svg viewBox="0 0 336 206"><defs>${shade}</defs><rect x="6" y="2" width="324" height="202" rx="10" fill="var(--body)"/><rect x="6" y="2" width="324" height="202" rx="10" fill="url(#sh)"/>${reel(84,'tl')}${reel(252,'tr')}
 <path d="M34 124L62 162H128M302 124L274 162H208" fill="none" stroke="#3b2417" stroke-width="3"/><circle cx="62" cy="162" r="7" fill="var(--metal)"/><circle cx="274" cy="162" r="7" fill="var(--metal)"/>
 <rect x="122" y="146" width="92" height="50" rx="5" fill="var(--metal)"/><rect x="126" y="150" width="84" height="42" rx="3" fill="var(--lamp)"/><path d="M136 176A46 46 0 0 1 200 176" fill="none" stroke="var(--lampink)" stroke-width="2" stroke-dasharray="1.500 5"/><path d="M182 165A46 46 0 0 1 200 176" fill="none" stroke="var(--needle)" stroke-width="4"/><g class="vu"><path d="M168 192V160" stroke="var(--needle)" stroke-width="2.200" stroke-linecap="round"/></g></svg>`}
};
window.drawMachine=(box,name,title)=>{
 box.innerHTML=(M[name]||M.radio)();const uid='m'+Math.random().toString(36).slice(2,7);
 box.innerHTML=box.innerHTML.replace(/id="(sh|gl|win)"/g,`id="${uid}$1"`).replace(/url\(#(sh|gl|win)\)/g,`url(#${uid}$1)`);
 const l=box.querySelector('.lab');if(l){l.textContent=title.length>27?title.slice(0,26).trim()+'…':title}
 moveMachine(box,0)};
window.moveMachine=(box,p)=>{const g=s=>box.querySelector(s);let e;
 if(e=g('.ndl'))e.style.transform=`translateX(${p*240}px)`;
 if(e=g('.arm'))e.style.transform=`rotate(${box.classList.contains('live')?16+p*17:0}deg)`;
 const reel=!!g('.vu'),a=reel?24:20,b=reel?58:44;
 if(e=g('.tl'))e.setAttribute('r',Math.sqrt(b*b-(b*b-a*a)*p));if(e=g('.tr'))e.setAttribute('r',Math.sqrt(a*a+(b*b-a*a)*p))};
})();
