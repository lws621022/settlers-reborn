// Original vector masters. Rebuild individual SVG assets with node scripts/fort-art.mjs.
import {writeFileSync} from 'node:fs'
const defs=`<defs>
 <linearGradient id="slate" x2="0" y2="1"><stop stop-color="#212e43"/><stop offset=".33" stop-color="#687e98"/><stop offset=".8" stop-color="#34475c"/><stop offset="1" stop-color="#172633"/></linearGradient>
 <linearGradient id="roof" x2=".2" y2="1"><stop stop-color="#692518"/><stop offset=".36" stop-color="#f0934a"/><stop offset=".82" stop-color="#be4723"/><stop offset="1" stop-color="#64231b"/></linearGradient>
 <linearGradient id="stone"><stop stop-color="#706052"/><stop offset=".3" stop-color="#edd6ae"/><stop offset=".62" stop-color="#bfac87"/><stop offset="1" stop-color="#675346"/></linearGradient>
 <linearGradient id="silk"><stop stop-color="#15385c"/><stop offset=".4" stop-color="#3e93b6"/><stop offset=".7" stop-color="#16416e"/><stop offset="1" stop-color="#427b9f"/></linearGradient>
 <pattern id="ashlar" patternUnits="userSpaceOnUse" width="21" height="16">
 <path d="M0 0H21M0 8H21M5 0V8M16 8V16" stroke="#4a3428" opacity=".55" fill="none" stroke-width="1.6"/>
 <path d="M0 2H20M0 10H21" stroke="#fff4c4" opacity=".5" stroke-width="1"/>
 </pattern>
 <pattern id="shingles" patternUnits="userSpaceOnUse" width="14" height="10" patternTransform="rotate(-5)">
 <path d="M0 0V4H14M7 5V9H14M0 9H7" stroke="#220e0a" fill="none" stroke-width="1" opacity=".68"/>
 <path d="M1 5H13M0 10H14" stroke="#fff6c6" opacity=".35" stroke-width="1"/>
 </pattern>
</defs>`
const path=(d,fill='none',stroke='#382619',w=2)=>`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`
const block=(d,color,pattern)=>path(d,color)+path(d,'url(#'+pattern+')','none')
const group=(x,y,body,scale=1)=>`<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`
const row=(n,x,y,dx,dy,fn)=>Array.from({length:n},(_,i)=>group(x+i*dx,y+i*dy,fn(i))).join('')
function pennant(x,y){
 return group(x,y,path('M0 7V-56','none','#442b15',5)+path('M-1 8V-57','none','#f7c360',1)+
 path('M0-51C24-62 30-37 64-48L50-33 61-22C31-14 24-38 0-24Z','url(#silk)','#e4ae4e')+
 path('M19-50L22-44 32-40 22-39 19-32 16-40 9-44 16-44Z','#ffda75','none')+
 path('M0-52L-4-57 0-65 4-57Z','#fed878'))
}
const window=()=>path('M-4 11V-5Q0-13 4-5V11Z','#2c2220','#674229',2)+path('M-2 10V-3L1-6V9','#f9a734','none')+path('M-7 12H7','none','#ecd399',3)
function gate(){
 return path('M-25 0V-33Q-24-54 0-60Q23-54 25-33V0Z','#443127','#392617',4)+
 path('M-19 0V-33Q-17-48 0-51Q18-48 19-33V0Z','#251e1d','#ba8d5e',3)+
 row(6,-15,-6,6,0,i=>path('M0 0V'+(-28-Math.min(i,5-i)*4),'none',i%2?'#824826':'#ac6631',5))+
 path('M-18-11H18M-18-29H18M0-46V-3','none','#332822',4)+
 path('M-26-29L-33-32-29-44-23-41M-8-55L-10-64H10L8-55M23-41L29-44 33-32 26-29','#d6b683')+
 path('M-25 0L-40 9 1 19 41 9 25 0Z','#b39366')
}
function tower(x,y,h,scale=1,roof='slate',flag=true){
 const wall='M-36 0L-30 -'+h+'H30L36 0Q25 25-36 0Z'
 const crown=path('M-44 25Q0 49 44 25L48-6H-48Z','#6b4125')+
 row(7,-39,16,12.8,0,i=>group(0,10-Math.abs(i-3)*3,path('M-5-19H5L4 5 1 16-4 5Z','#af8150')+path('M-3-14V4','none','#f5ce89',2)))+
 path('M-48 7Q0 31 48 7L47-30-47-30Z','#302521')+row(7,-43,-19,14.3,0,i=>group(0,10-Math.abs(i-3)*3,path('M-3 0V26H3V0Z','#b8824e')))+
 path('M-51 9Q0 37 51 9','none','#d9a360',5)+path('M-51 15Q0 43 51 15','none','#583622',4)
 const tile=block('M-56-20Q-21-46 0-96Q21-46 56-20Q0 10-56-20Z','url(#'+roof+')','shingles')+
 path('M0-94L20-10 55-20Z','#150f1444','none')+path('M-56-21Q0 8 56-21M-29-11L0-95 29-11','none','#f1b55b',3)
 return group(x,y,block(wall,'url(#stone)','ashlar')+
 path('M-40 2Q0 24 40 2L38-12Q0 8-38-12Z','url(#stone)')+
 group(-9,42-h,window())+group(17,58-h,window())+group(0,-h,crown+tile+(flag?pennant(0,-90):'')),scale)
}
function hall(){
 return block('M-116-74L20-35V50L-116 9Z','#e1ba7b','ashlar')+
 block('M20-35L114-77V6L20 50Z','#b38457','ashlar')+
 row(5,-110,-54,30,9,()=>path('M0-15V67M1 6L28 39','none','#5f3621',6)+group(15,21,window()))+
 path('M-116-16L20 25 114-19M-117 1L20 43 114 0','none','#59341f',6)+
 path('M20-39L69-134 120-81 20-26Z','#d4a45d')+
 block('M-129-71L-66-167 77-130 24-26Z','url(#roof)','shingles')+
 path('M-129-71L24-26 77-130-66-167','none','#713619',9)+
 path('M-129-74L24-29 77-133-66-170M77-133L127-76','none','#ffc371',4)+
 row(3,-80,-103,40,12,()=>path('M-11 14V-7L0-23 14-5V18Z','#865932')+window()+path('M-15-6L0-25 17-3','none','#f5c77a',4))+
 group(71,23,gate(),.94)+group(64,-66,window())+pennant(-28,-153)
}
const ring=path('M8 288L138 227 313 279 184 365 11 311Z','#54372077','none')+
 path('M18 287L146 233 304 276 170 354 18 308Z','#907652','#4b4533',3)
const battlement=block('M-85-15V-83L4-55 84-87V-23L4 18Z','url(#stone)','ashlar')+
 row(6,-82,-84,15,4.6,()=>path('M0 0V-13L10-10V4Z','#d7c59f'))+
 row(5,10,-58,15,-6,()=>path('M0 0V-12L10-16V-4Z','#ae936d'))+group(3,14,gate())
const works={
 barracks:group(152,278,hall())+tower(56,310,96,.71,'slate',false),
 watchtower:tower(154,302,123,1.15,'roof')+group(145,310,gate(),.76),
 frontierFort:tower(150,246,131,1,'slate')+group(155,319,battlement)+tower(66,306,119,.85,'roof',false)+tower(249,306,119,.85,'roof',false)
}
for(const [name,body] of Object.entries(works)){
 writeFileSync('public/art/'+name+'.svg',`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="384" viewBox="0 0 320 384" stroke-linejoin="round">
${defs}
${ring}
${body}
</svg>\n`)
}
