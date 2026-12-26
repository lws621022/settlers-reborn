import cfg from '../../data/territory.json'
import { index, inBounds, type Cell } from '../../world/hex'
import type { Building } from '../../world/model'
import type { WorkerSystem } from '../workers/system'
import { blueprint } from '../construction/placement'
import { connected, edge, influence, radius, type Source } from './influence'
import { VisionSystem } from './vision'
import { Exploration } from './exploration'
import { Clearance } from './clearance'

export class TerritorySystem {
  readonly initial=new Set<number>()
  readonly control=new Map<number,number>()
  readonly owned=new Set<number>()
  readonly sources=new Map<number,Source>()
  readonly vision:VisionSystem
  readonly exploration:Exploration
  readonly clearance:Clearance
  lastMs=0
  changes=0
  private get world(){return this.s.changes.world}
  constructor(readonly s:WorkerSystem,fog:boolean){
    this.world.tiles.forEach((t,i)=>{if(t.owner===s.owner){this.initial.add(i);this.owned.add(i)}})
    this.vision=new VisionSystem(this.world,fog,s.owner)
    this.vision.update(s)
    this.exploration=new Exploration(s,this.vision)
    this.clearance=new Clearance(s)
    s.frontier=this
  }
  // Census queries only. Land is not transferred by military occupation.
  domain(owner:number){
    if(owner===this.s.owner)return new Set(this.owned)
    const ids=new Set<number>()
    this.world.tiles.forEach((t,i)=>{if((t.owner??0)===owner)ids.add(i)})
    return ids
  }
  location(b:Building){
    if(b.kind!=='expansionOutpost')return ''
    const linked=connected(this.world,this.owned,this.s.owner)
    if(b.footprint.concat(b.entrances).some(p=>!linked.has(index(this.world,p))))return '哨站需在與城鎮相連的我方土地'
    return edge(this.world,b,this.owned)?'':'請選有相鄰中立陸地的領土邊緣'
  }
  union(except?:number){
    const all=new Set(this.initial)
    for(const source of this.sources.values())if(source.id!==except)for(const i of source.cells)all.add(i)
    return all
  }
  private apply(all:Set<number>){
    const delta=new Map<number,number|null>()
    for(const id of this.owned)if(!all.has(id))delta.set(id,null)
    for(const id of all)if(!this.owned.has(id))delta.set(id,this.s.owner)
    if(!delta.size)return
    this.s.changes.claim(delta,this.s.owner)
    for(const [id,v] of delta)if(v)this.owned.add(id);else this.owned.delete(id)
    this.changes++
  }
  activate(b:Building){
    if(b.kind==='expansionOutpost')this.sources.set(b.id,{id:b.id,reach:0,next:this.s.tick+cfg.growthInterval,cells:influence(this.world,b,0)})
  }
  grow(){
    this.lastMs=0
    let began:number|undefined
    for(const src of this.sources.values()){
      if(src.reach>=radius||src.next>this.s.tick)continue
      began??=performance.now()
      const b=this.s.logistics!.construction.sites.get(src.id)!.building
      src.cells=influence(this.world,b,++src.reach)
      src.next=this.s.tick+cfg.growthInterval
    }
    if(began!==undefined){this.apply(this.union());this.lastMs=performance.now()-began}
    this.vision.update(this.s)
  }
  removal(id:number){
    if(!this.sources.has(id))return ''
    const all=this.union(id),link=connected(this.world,all,this.s.owner), w=this.world
    const loses=(p:Cell)=>{const k=index(w,p);return this.owned.has(k)&&(!all.has(k)||!link.has(k))}
    for(const b of w.buildings)if(b.id!==id&&b.footprint.concat(b.entrances).some(loses))
      return b.kind==='expansionOutpost'?'其他哨站將失去連接':'既有建築或工地將失去領土'
    for(const src of this.sources.values())if(src.id!==id&&src.cells.some(i=>!link.has(i)))return '其他據點將斷線'
    for(const p of this.clearance.plans){
      const b=blueprint(p.kind,p.center,0)
      if(b.footprint.concat(b.entrances).some(loses))return '有等待清場的施工計畫'
    }
    for(const f of this.s.changes.fields.values())if(loses(f))return '農田依賴此領土'
    for(const g of w.goods.values())if(loses(g))return '請先搬走地面物資'
    for(const j of this.s.jobs.all.values()){
      const t=j.task
      if(('node' in t&&loses(t.node))||('plot' in t&&loses(t.plot))||(j.spot&&loses(j.spot)))return '工作位置或採集預約仍在使用'
    }
    const l=this.s.logistics!
    for(const d of l.industry.state.nodes)if(d.claims.length&&loses(d))return '有尚未結算的礦脈預約'
    if(l.industry.state.orders.some(loses)||l.industry.state.surveys.some(o=>!o.done&&loses(o)))return '有待完成的探勘'
    if(l.cultivation?.checkpoint().trees.some(([i])=>loses(w.tiles[i])))return '有待成熟的樹苗'
    return ''
  }
  retire(id:number){
    if(this.sources.delete(id))this.apply(this.union())
  }
  checkpoint(){
    const {vision:v}=this
    return {initial:[...this.initial],sources:[...this.sources.values()],plans:this.clearance.plans,
      exploration:this.exploration.checkpoint(),fog:v.fog,memory:[...v.memory.values()],visible:v.visible}
  }
  resume(state:ReturnType<TerritorySystem['checkpoint']>){
    const {initial,sources,plans,memory,visible,exploration}=state
    const fail=()=>{throw Error('領土或探索資料不一致')}
    this.initial.clear()
    for(const k of initial){if(!this.owned.has(k)||this.initial.has(k))fail();this.initial.add(k)}
    for(const src of sources){
      const site=this.s.logistics!.construction.sites.get(src.id)
      if(!site||site.state!=='Completed'||site.building.kind!=='expansionOutpost'||this.sources.has(src.id)||
        src.reach>radius||(src.reach<radius&&(src.next<=this.s.tick||src.next>this.s.tick+cfg.growthInterval))||JSON.stringify(influence(this.world,site.building,src.reach))!==JSON.stringify(src.cells))fail()
      this.sources.set(src.id,src)
    }
    const expected=this.union(),linked=connected(this.world,expected,this.s.owner)
    if(expected.size!==this.owned.size||[...expected].some(k=>!this.owned.has(k)))fail()
    for(const b of this.world.buildings)if(b.owner===this.s.owner&&b.kind==='expansionOutpost'&&(!linked.has(index(this.world,b))||this.sources.has(b.id)===!!b.stage))fail()
    for(const p of plans){
      const b=blueprint(p.kind,p.center,0)
      if(p.since>this.s.tick||b.footprint.concat(b.entrances).some(t=>!inBounds(this.world,t)||this.s.changes.buildingAt(t)||this.clearance.held.has(index(this.world,t))))fail()
      this.clearance.plans.push(p);this.clearance.refresh()
    }
    this.vision.restore(memory,visible)
    const ids=new Set<number>(), targets=new Set<number>()
    for(const g of exploration.goals){
      const k=index(this.world,g.cell)
      if(targets.has(k))fail()
      targets.add(k)
      if(!g.job)continue
      const j=this.s.jobs.all.get(g.job)
      if(!j||ids.has(g.job)||j.task.kind!=='move'||!this.s.workers.some(w=>w.id===j.workerId&&w.profession==='explorer'))fail()
      ids.add(g.job)
    }
    Object.assign(this.exploration,exploration)
  }
}
