import {Rectangle,Texture} from 'pixi.js'
import type {Role,Unit} from '../simulation/military/model'

const cache=new Map<string,Texture[]>()
const size=64,pitch=size*2,frames=28
function paint(c:CanvasRenderingContext2D,dir:number,i:number,role:Role,owner:number){
  const [blue,light,shade]=owner===3?['#aa4381','#ff9bcc','#6d1c4c']:
    owner===2?['#bd392b','#ff8362','#641e23']:['#246699','#61c1e0','#133956']
  const bow=role==='archer',rear=dir===0||dir===5,profile=dir===1||dir===4
  const gait=i<8?Math.sin(i*Math.PI/4):0,idle=i>=8&&i<12?Math.sin(i*Math.PI/2):0
  const attack=i>=12&&i<18?[-.4,-.65,.4,1,.6,.2][i-12]:0,hit=i>=18&&i<20
  const death=i>=20&&i<24?(i-19)/4:0,guard=i>=24?Math.sin(i*Math.PI/2):0
  function draw(path:string,fill='',line='#261b17',width=1.25){
    const p=new Path2D(path)
    if(fill){c.fillStyle=fill;c.fill(p)}
    if(line){c.lineWidth=width;c.strokeStyle=line;c.stroke(p)}
  }
  function oval(x:number,y:number,rx:number,ry:number,color:string){
    c.beginPath();c.ellipse(x,y,rx,ry,0,0,2*Math.PI);c.fillStyle=color;c.fill()
  }
  c.scale(dir<3?1:-1,1)
  c.lineCap='round';c.lineJoin='round'
  if(death){c.translate(8*death,-2*death);c.rotate(-death*1.51)}
  const leg=(side:number)=>{
    c.save();c.translate(side*(profile?1.4:3)+gait*side*3,Math.min(0,gait*side*3)-(side>0&&rear?2:0))
    draw('M-2.5-14H2L1.8-5 4-3 4-1Q2 1-3 0Z',side===1?'#744225':'#4c2c21')
    draw('M-2-7H2M-2-10H2','','#c89a55',1)
    c.restore()
  }
  leg(-1);leg(1)
  c.translate(attack*2,Math.abs(gait)-idle*.63)
  if(hit)c.rotate(-.24)
  const gear=c.createLinearGradient(-6,0,6,0)
  for(const [a,b] of [[0,'#414553'],[.32,'#e7eff5'],[.6,'#8096a3'],[1,'#3c4451']] as const)gear.addColorStop(a,b)
  draw('M-6-23Q-9-16-10-8L4-10 6-22Z',shade)
  draw('M-6-22Q-2-26 6-22L5-15 7-9Q0-6-7-10L-5-16Z',blue)
  draw('M-5-19L-3-15-4-10M5-20L4-15 5-10','',light,1.35)
  draw('M-6-14Q0-12 6-14','','#492d1c',2.8)
  draw('M-1-14H2V-12H-1Z','#d9a446','#f8d579',.6)
  const shield=()=>{
    c.save();c.translate(-4+(profile?3:0),-16+gait-guard)
    draw('M-6-5Q-2-8 6-6L5 2Q4 7 0 9Q-6 6-6 1Z',shade,'#342317',2)
    draw('M-5-5L5-5 4 2Q3 5 0 7Q-4 4-5 1Z',blue,'#f4b95e',1.6)
    draw('M0-4L1-1 4 0 1 1 0 5-1 1-4 0-1-1Z','#ffe69b','')
    c.restore()
  }
  if(bow){
    draw('M-6-14L-10-24 -6-26-1-15Z','#81462a')
    draw('M-7-24L-10-30M-9-25L-13-29M-5-25L-7-31','','#f1d790',1.1)
  }else if(rear)shield()
  c.save();c.translate(profile?2:1,-26)
  draw('M-5-1Q-4-7 4-5L6 0 7 2 5 3 4 6H-3Z',rear?'#513825':'#e2a270')
  if(!rear){
    oval(4,0,.92,1.22,'#2e1a18')
    if(!profile)oval(-1,0,.92,1.22,'#2e1a18')
    draw('M-4 1Q0 6 5 3L4 6 0 7-5 4Z','#824328','#64351e',.7)
  }
  if(bow){
    draw('M-6 5L-8-2Q-10-11 1-9L7-3Q0-5-3 2L-1 6Z',rear?blue:'#6f502d')
    draw('M-6-3Q-4-8 3-7','',light,1.5)
  }else{
    draw('M-6 0Q-6-9 0-9T6-2L8 0Q0-2-7 1Z','#85939a')
    c.fillStyle=gear;c.fill(new Path2D('M-5-1Q-5-8 0-8T5-2Z'))
    draw('M-6 1Q0-2 7 0','','#ffd07a',1.2)
    draw('M-1-8Q-8-13-10-8L-6-10-3-7Z',light,shade,.8)
    if(!rear)draw('M-4 0V4M2-1V2','','#adb7ad',1.6)
  }
  c.restore()
  c.save()
  c.translate(6+3*attack,-17-gait*1.2-guard*.9)
  draw('M-2-3L4 0 2 3-3 1Z',bow?'#876133':'#9dabb2')
  if(bow){
    c.translate(6+attack,0)
    draw('M-3-10Q6-2-3 10','','#382012',3.2)
    draw('M-3-10Q6-2-3 10','','#e1a653',1.65)
    draw('M-3-10L'+(-4-5*Math.abs(attack))+' 0 -3 10','','#f2e8bd',.75)
    if(attack)draw('M-10 0H10M7-2L10 0 7 2','','#f4e3ae',1)
  }else{
    c.translate(3,0);c.rotate(.25+1.41*attack)
    draw('M-1-3L-1-14 0-18 2-14 1-3Z','#dcf6f5','#3c4448',1)
    draw('M0 3V-3M-3-4H4','','#ecac4b',2)
  }
  oval(0,1,2.3,2.3,'#834a28')
  c.restore()
  if(!bow&&!rear)shield()
  if(hit)oval(-1,-20,3,3,'#fff8bf')
}

export function soldier(role:Role,owner:number,dir:number,frame:number){
  const key=role+owner
  let atlas=cache.get(key)
  if(!atlas){
    const canvas=document.createElement('canvas')
    canvas.width=frames*pitch;canvas.height=6*pitch
    const c=canvas.getContext('2d')!
    for(let d=0;d<6;d++)for(let i=0;i<frames;i++){
      c.setTransform(2,0,0,2,(i+.5)*pitch,d*pitch+97)
      paint(c,d,i,role,owner)
    }
    const {source}=Texture.from(canvas)
    source.autoGenerateMipmaps=true
    atlas=Array.from({length:frames*6},(_,j)=>new Texture({source,frame:new Rectangle(j%frames*pitch,Math.floor(j/frames)*pitch,pitch,pitch)}))
    cache.set(key,atlas)
  }
  return atlas[dir*frames+frame]
}
export function stance(u:Unit,tick:number,walking:boolean,walk:number){
  if(u.hit&&tick-u.hit<4)return 18+Math.floor((tick-u.hit)/2)
  if(u.lastShot&&tick-u.lastShot<12)return 12+Math.floor((tick-u.lastShot)/2)
  return walking?Math.floor(walk*10)%8:(u.inside?24:8)+Math.floor((tick+u.id)/7)%4
}
