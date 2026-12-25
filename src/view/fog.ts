import { Container, Sprite, Texture } from 'pixi.js'
import { index, neighbor } from '../world/hex'
import type { Field, World } from '../world/model'
import { Visibility, type VisionSystem } from '../simulation/territory/vision'
import type { Camera } from './camera'
import type { Projection } from './projection'
import { inBounds } from '../world/hex'
import type { Surface } from '../world/atlas'

/** A redacted display world. Hidden tiles have no live references to resources or height. */
export class PlayerMap {
  readonly world:World
  private readonly fields=new Map<number,Field>()
  constructor(readonly vision:VisionSystem){
    const w=vision.world
    this.world={...w,tiles:w.tiles.map(({col,row})=>({col,row,terrain:'grass',elevation:2,height:2,moisture:0,slope:0,owner:null})),
      buildings:[],resources:new Map(),goods:new Map(),barriers:new Set(),fields:this.fields,
      atlas:w.atlas?{...w.atlas,sites:[],landmarks:[],cover:Array<Surface>(w.tiles.length).fill('grass')}:undefined}
    this.refresh([...vision.changed,...vision.memory.keys()])
    this.buildings()
    vision.changed.clear()
  }
  buildings(){
    const v=this.vision
    this.world.buildings=v.world.buildings.filter(b=>v.live(b))
    for(const m of v.memory.values())if(m.building)this.world.buildings.push(m.building)
  }
  refresh(ids:readonly number[]){
    const v=this.vision,w=v.world,out=this.world,land:number[]=[]
    for(const id of ids){
      const live=v.state(id)===Visibility.Visible,m=v.memory.get(id)
      if(!live&&!m)continue
      const t=live?w.tiles[id]:m!.tile
      const cover=live?w.atlas?.cover[id]:m?.cover as Surface|undefined
      if(out.tiles[id].owner!==t.owner||out.tiles[id].terrain!==t.terrain||out.tiles[id].height!==t.height||out.atlas?.cover[id]!==cover)land.push(id)
      out.tiles[id]={...t}
      if(out.atlas&&cover)out.atlas.cover[id]=cover
      const r=live?w.resources.get(id):m?.resource
      if(r)out.resources.set(id,r);else out.resources.delete(id)
      const f=live?w.fields?.get(id):m?.field
      if(f)this.fields.set(id,f);else this.fields.delete(id)
      const g=live&&w.goods.get(id)
      if(g)out.goods.set(id,g);else out.goods.delete(id)
      if(live&&w.barriers.has(id))out.barriers.add(id);else out.barriers.delete(id)
    }
    return land
  }
}


const side=384
const fade=[[90,.06],[68,.12],[48,.17],[30,.26],[18,.33],[10,.45],[4,.64]]
type Chunk={canvas:HTMLCanvasElement; sprite:Sprite; dirty:boolean}
export class FogOfWar {
  readonly layer=new Container()
  private cache=new Map<string,Chunk>()
  private lastOutline=false
  private key=''
  outline=false
  constructor(private map:Projection,private vision:VisionSystem){}
  invalidate(ids:readonly number[]){
    this.key=''
    for(const id of ids){
      const {x,y}=this.map.centers[id]
      for(let i=Math.floor((x-130)/side);i<=Math.floor((x+130)/side);i++)
        for(let j=Math.floor((y-155)/side);j<=Math.floor((y+155)/side);j++){
          const chunk=this.cache.get(i+':'+j)
          if(chunk)chunk.dirty=true
        }
    }
  }
  private raster(x:number,y:number,c:Chunk){
    const ctx=c.canvas.getContext('2d')!,{map,vision:v}=this
    ctx.setTransform(1,0,0,1,-x,-y)
    ctx.clearRect(x,y,side,side)
    const fog=new Path2D(),memory=new Path2D(),coast=new Path2D(),outline=new Path2D()
    for(const t of map.visible({left:x,top:y,right:x+side,bottom:y+side},100)){
      const state=v.state(index(map.world,t))
      const pts=map.corners(t)
      if(state!==Visibility.Visible){
        const shape=state===Visibility.Unexplored?fog:memory
        shape.moveTo(pts[0].x,pts[0].y)
        for(let i=1;i<6;i++)shape.lineTo(pts[i].x,pts[i].y)
        shape.closePath()
      }
      if(!state)continue
      for(let i=0;i<6;i++){
        const q=neighbor(t,i)
        if(!inBounds(map.world,q))continue
        const other=v.state(index(map.world,q))
        if(other>=state)continue
        const a=pts[i],b=pts[(i+1)%6]
        if(!other){coast.moveTo(a.x,a.y);coast.lineTo(b.x,b.y)}
        if(this.outline&&state===Visibility.Visible){outline.moveTo(a.x,a.y);outline.lineTo(b.x,b.y)}
      }
    }
    ctx.globalAlpha=1
    ctx.fillStyle='rgba(37,50,68,.6)';ctx.fill(memory)
    ctx.fillStyle=ctx.strokeStyle='#111e2a'
    ctx.fill(fog);ctx.lineWidth=1.6;ctx.stroke(fog)
    ctx.lineCap='round'
    for(const [width,alpha] of fade){ctx.globalAlpha=alpha;ctx.lineWidth=width;ctx.stroke(coast)}
    ctx.globalAlpha=1;ctx.strokeStyle='#ffdc83';ctx.lineWidth=2;ctx.stroke(outline)
    c.sprite.texture.source.update()
    c.dirty=false
  }
  update(camera:Camera){
    const b=camera.bounds
    const x0=Math.floor(b.left/side),x1=Math.ceil(b.right/side),y0=Math.floor(b.top/side),y1=Math.ceil(b.bottom/side)
    const key=[x0,x1,y0,y1,this.outline].join('/')
    if(key===this.key)return
    this.key=key
    for(const c of this.cache.values()){
      c.sprite.visible=false
      if(this.lastOutline!==this.outline)c.dirty=true
    }
    this.lastOutline=this.outline
    for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++){
      const k=i+':'+j
      let c=this.cache.get(k)
      if(!c){
        const canvas=document.createElement('canvas')
        canvas.width=canvas.height=side
        c={canvas,sprite:new Sprite(Texture.from(canvas,true)),dirty:true}
        c.sprite.position.set(i*side,j*side)
        this.layer.addChild(c.sprite)
        this.cache.set(k,c)
      }
      c.sprite.visible=true
      if(c.dirty)this.raster(i*side,j*side,c)
    }
    for(const [key,c] of this.cache)if(!c.sprite.visible&&this.cache.size>56){
      c.sprite.destroy({texture:true,textureSource:true});this.cache.delete(key)
    }
  }
  destroy(){
    for(const c of this.cache.values())c.sprite.destroy({texture:true,textureSource:true})
    this.cache.clear()
  }
}
