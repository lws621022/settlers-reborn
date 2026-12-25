import { Graphics } from 'pixi.js'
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

/** Padded, camera-local polygons use the same shared projected vertices as the terrain. */
export class FogOfWar {
  readonly layer=new Graphics()
  private key=''
  outline=false
  constructor(private map:Projection,private vision:VisionSystem){}
  update(camera:Camera){
    const {map,vision:v}=this,b=camera.bounds
    const key=[v.revision,Math.floor(b.left/140),Math.floor(b.top/140),Math.floor(b.right/140),Math.floor(b.bottom/140),this.outline].join('/')
    if(key===this.key)return
    this.key=key
    const g=this.layer.clear()
    const edges:number[][]=[]
    for(const t of map.visible(b,175)){
      const id=index(map.world,t),state=v.state(id)
      if(state===Visibility.Visible&&!this.outline&&[0,1,2,3,4,5].every(i=>v.known(neighbor(t,i))))continue
      const pts=map.corners(t)
      if(state!==Visibility.Visible){
        const hidden=state===Visibility.Unexplored
        const color=hidden?0x111e2a:0x253244
        g.poly(pts.flatMap(p=>[p.x,p.y])).fill({color,alpha:hidden?1:.59})
        if(hidden)g.stroke({color,width:1.6})
      }
      for(let i=0;i<6;i++){
        const q=neighbor(t,i)
        if(!inBounds(map.world,q))continue
        const other=v.state(index(map.world,q))
        if(other>=state)continue
        const a=pts[i],c=pts[(i+1)%6]
        if(other===Visibility.Unexplored){
          edges.push([a.x,a.y,c.x,c.y])
        }
        if(this.outline&&state===Visibility.Visible)
          g.moveTo(a.x,a.y).lineTo(c.x,c.y).stroke({color:0xffdc83,width:2,alpha:.94})
      }
    }
    // Feather the frontier in projected space after the solid mask.
    for(const [width,alpha] of [[95,.055],[79,.07],[66,.105],[53,.125],[42,.16],[33,.19],[24,.26],[16,.29],[10,.32],[6,.45],[3,.6]]){
      for(const [x,y,u,t] of edges)g.moveTo(x,y).lineTo(u,t)
      if(edges.length)g.stroke({color:0x111e2a,width,alpha,cap:'round'})
    }
  }
}
