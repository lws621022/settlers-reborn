import {Container, Graphics, Sprite, type Texture} from 'pixi.js'
import cfg from '../data/military.json'
import type {MilitarySystem} from '../simulation/military/system'
import type {Unit} from '../simulation/military/model'
import type {Worker} from '../simulation/workers/model'
import type {Point} from '../world/hex'
import type {Projection} from './projection'
import {soldier,stance} from './soldier-art'

export class ArmyLayer {
  readonly overlay=new Graphics()
  readonly selection=new Set<number>()
  showControl=false
  private pool:Sprite[]=[]
  private used=0
  constructor(private map:Projection,private layer:Container,private fort:Texture){}
  private place(texture:Texture,p:Point,width:number,anchor:number){
    const body=this.pool[this.used]??=this.layer.addChild(new Sprite())
    body.visible=true
    body.alpha=1
    body.texture=texture
    body.anchor.set(.5,anchor)
    body.position.set(p.x,p.y)
    body.zIndex=p.y
    body.scale.set(width/texture.width)
    this.used++
    return body
  }
  pose(m:MilitarySystem,u:Unit,w:Worker,body:Sprite,ground:Graphics){
    const {x,y}=body,t=m.s.tick,g=this.overlay,color=cfg.teams[u.owner].color
    body.texture=soldier(u.role,u.owner,w.direction,stance(u,t,!!w.next,w.walk))
    body.anchor.set(.5,97/128)
    body.scale.set(52/body.texture.width)
    if(this.selection.has(w.id)){
      ground.ellipse(x,y,16,8).fill({color:0xffcd58,alpha:.19}).stroke({width:4,color:0x382615})
        .ellipse(x,y,16,8).stroke({width:2,color:0xffdf76})
    }
    g.roundRect(x-13,y-40,26,5,1).fill(0x1d1713)
      .rect(x-12,y-39,24*u.hp/cfg.units[u.role].hp,3).fill(color)
    if(u.owner===1){
      const squad=m.data.groups.findIndex(group=>group.includes(w.id))
      if(squad>0){
        g.poly([x-11,y-44,x-11,y-53,x+11,y-53,x+11,y-46,x,y-43]).fill(0x153957).stroke({color:0xedce83,width:1})
        for(let j=0;j<squad;j++)g.rect(x-(squad-1)*1.05+j*2.1-.65,y-51.5,1.4,5).fill(0xfce796)
      }
    }
  }
  update(m?:MilitarySystem,alpha=0){
    const g=this.overlay.clear()
    this.used=0
    if(!m)return
    const v=m.eye(1),tick=m.s.tick
    if(this.showControl)for(const [k,owner] of m.s.frontier!.control){
      const t=this.map.world.tiles[k]
      if(!v.live(t))continue
      g.poly(this.map.corners(t).flatMap(p=>[p.x,p.y])).fill({color:cfg.teams[owner].color,alpha:.13})
    }
    for(const p of m.data.posts){
      if(!v.live(p.cell))continue
      const a=this.map.center(p.cell)
      if(p.fixed)this.place(this.fort,a,124,.88)
      const x=a.x+22,y=a.y-(p.kind==='watchtower'?109:95)
      const color=cfg.teams[p.owner].color
      g.moveTo(x,y+21).lineTo(x,y-15).stroke({width:2,color:0x442713})
       .poly([x,y-14,x+24,y-11,x+19,y-3,x+24,y+3,x,y+1]).fill(color).stroke({width:1.3,color:0xffdf94})
       .poly([x+9,y-10,x+13,y-5,x+9,y-1,x+5,y-5]).fill(0xffedac)
      if(p.contested||p.captor||p.hp<cfg[p.kind].hp){
        g.rect(x-42,y-22,55,6).fill(0x211c17).rect(x-41,y-21,53*(p.progress?p.progress/cfg.capture:p.hp/cfg[p.kind].hp),4)
          .fill(p.progress?cfg.teams[p.captor].color:0xf9d56a)
      }
    }
    for(const a of m.data.shots){
      if(!v.live(a.from)||!v.live(a.to))continue
      const p=this.map.center(a.from),q=this.map.center(a.to)
      const t=(tick+alpha-a.tick)/9
      const dx=q.x-p.x,dy=q.y-p.y
      const x=p.x+t*dx,y=p.y-19+t*dy-32*Math.sin(t*Math.PI)
      const angle=Math.atan2(dy-32*Math.PI*Math.cos(t*Math.PI),dx)
      const ex=x-16*Math.cos(angle),ey=y-16*Math.sin(angle)
      g.moveTo(ex,ey).lineTo(x,y).stroke({color:0x30211b,width:3}).moveTo(ex,ey).lineTo(x,y).stroke({color:0xffe6a2,width:1.35})
    }
    for(let i=m.data.fallen.length-1;i>=0;i--){
      const f=m.data.fallen[i],age=tick-f.tick
      if(age>=24)break
      if(v.live(f.cell))this.place(soldier(f.role,f.owner,f.direction,20+Math.min(3,Math.floor(age/3))),this.map.center(f.cell),52,97/128).alpha=Math.min(1,(24-age)/12)
    }
    for(let i=this.used;i<this.pool.length;i++)this.pool[i].visible=false
  }
}
