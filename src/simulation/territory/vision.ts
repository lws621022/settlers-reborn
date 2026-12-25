import settings from '../../data/territory.json'
import { index, inBounds, type Cell } from '../../world/hex'
import type { Tile, Resource, World, Building, Field } from '../../world/model'
import type { WorkerSystem } from '../workers/system'
import { disk } from './influence'

export enum Visibility { Unexplored, Explored, Visible }
export interface Memory {
  id:number
  tile:Tile
  resource?:Resource
  building?:Building
  field?:Field
  cover?:string
}
type Eye={id:number;radius:number;frame:number}
const range=settings.vision
export class VisionSystem {
  readonly counts:Uint16Array
  readonly seen:Uint8Array
  readonly memory=new Map<number,Memory>()
  readonly changed=new Set<number>()
  private eyes=new Map<number,Eye>()
  private touched=new Map<number,number>()
  private frame=0
  visible=0
  explored=0
  revision=0
  lastMs=0
  constructor(readonly world:World,readonly fog:boolean,readonly player=1){
    this.counts=new Uint16Array(world.tiles.length)
    this.seen=new Uint8Array(world.tiles.length)
    if(!fog)this.visible=this.explored=world.tiles.length
  }
  state(id:number):Visibility {
    if(!this.world.tiles[id])return Visibility.Unexplored
    return !this.fog||this.counts[id]?Visibility.Visible:this.seen[id]?Visibility.Explored:Visibility.Unexplored
  }
  live(p:Cell){return inBounds(this.world,p)&&this.state(index(this.world,p))===Visibility.Visible}
  known(p:Cell){return inBounds(this.world,p)&&this.state(index(this.world,p))!==Visibility.Unexplored}
  private adjust(eye:Eye,delta:number){
    disk(this.world,this.world.tiles[eye.id],eye.radius,k=>{
      if(!this.touched.has(k))this.touched.set(k,this.counts[k])
      this.counts[k]+=delta
    })
  }
  private eye(key:number,cell:Cell,radius:number){
    const id=index(this.world,cell),old=this.eyes.get(key)
    if(old?.id===id&&old.radius===radius){old.frame=this.frame;return}
    if(old)this.adjust(old,-1)
    const next={id,radius,frame:this.frame}
    this.eyes.set(key,next)
    this.adjust(next,1)
  }
  update(s:WorkerSystem){
    if(!this.fog)return
    const start=performance.now()
    this.frame++
    for(const w of s.workers)if(w.owner===this.player)this.eye(w.id,w.cell,s.military?.sight(w.id)??(w.profession==='explorer'?range.explorer:range.worker))
    for(const b of this.world.buildings)if(b.owner===this.player&&!b.stage&&!s.military?.post(b.id))
      this.eye(-b.id,b,b.kind==='hall'?range.hall:b.kind==='expansionOutpost'?range.expansionOutpost:range.building)
    for(const p of s.military?.data.posts??[])if(p.owner===this.player)this.eye(-p.id,p.cell,s.military!.range(p))
    for(const [k,eye] of this.eyes)if(eye.frame!==this.frame){this.adjust(eye,-1);this.eyes.delete(k)}
    for(const [k,old] of this.touched){
      if(!!old===!!this.counts[k])continue
      if(old){
        const t=this.world.tiles[k],b=s.changes.buildingAt(t)
        this.memory.set(k,structuredClone({id:k,tile:t,resource:this.world.resources.get(k),field:this.world.fields?.get(k),
          building:b&&index(this.world,b)===k?b:undefined,cover:this.world.atlas?.cover[k]}))
        this.visible--
      }else{
        if(!this.seen[k]){this.seen[k]=1;this.explored++}
        this.visible++
        this.memory.delete(k)
      }
      this.changed.add(k)
      this.revision++
    }
    this.touched.clear()
    this.lastMs=performance.now()-start
  }
  restore(memory:Memory[],visible:number){
    if(visible!==this.visible||(!this.fog&&memory.length))throw Error('視野來源不一致')
    for(const m of memory){
      const k=m.id
      if(!inBounds(this.world,m.tile)||index(this.world,m.tile)!==k||this.seen[k]||
        (m.resource&&m.resource.id!==k)||[m.field,m.resource,m.building].some(v=>v&&(!inBounds(this.world,v)||index(this.world,v)!==k)))throw Error('探索記憶位置錯誤')
      this.seen[k]=1; this.memory.set(k,m); this.explored++
    }
  }
}
