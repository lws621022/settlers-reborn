import { distance, index, inBounds, neighbors, type Cell } from '../../world/hex'
import config from '../../data/territory.json'
import type { WorkerSystem } from '../workers/system'
import type { VisionSystem } from './vision'
import type { Job } from '../workers/jobs'
import type { Worker } from '../workers/model'
import { disk } from './influence'

export type ExploreOrder={type:'target';cell:Cell}|{type:'stop'|'home'|'auto'}
type Goal={cell:Cell; attempts:number;job?:number;retry:number;automatic:boolean}
export class Exploration {
  readonly orders:ExploreOrder[]=[]
  readonly goals:Goal[]=[]
  auto=false
  next=0
  failed=0
  completed=0
  constructor(private s:WorkerSystem,private vision:VisionSystem){}
  command(c:ExploreOrder){
    if(c.type==='target'){
      if(inBounds(this.vision.world,c.cell))this.orders.push({type:'target',cell:{col:c.cell.col,row:c.cell.row}})
    }else this.orders.push({...c})
  }
  checkpoint(){
    const {orders,goals,auto,next,failed,completed}=this
    return {orders,goals,auto,next,failed,completed}
  }
  update(){
    const {s}=this
    for(const c of this.orders){
      if(c.type==='stop'||c.type==='home'){
        this.auto=false
        for(const g of this.goals.splice(0))if(g.job)s.cancel(g.job)
        for(const w of s.workers)if(w.profession==='explorer'&&!w.cargo)s.order(w,c.type==='home'?{kind:'return',buildingId:this.vision.world.buildings[0].id}:null)
        continue
      }
      const pop=s.logistics?.population
      if(pop&&!pop.targets.explorer&&!pop.pending('explorer'))pop.target('explorer',1)
      if(c.type==='auto'){this.auto=true;this.next=0}
      else if(c.type==='target'&&!this.goals.some(g=>!distance(g.cell,c.cell)))
        this.goals.push({cell:c.cell,retry:0,automatic:false,attempts:0})
    }
    this.orders.length=0
  }
  // Search only the visible, walkable side of the frontier. Never query hidden resources.
  private frontier(w:Worker){
    const {world}=this.vision
    // Only approach a frontier reachable from this scout, including on archipelagos.
    const queue=[w.cell],seen=new Set([index(world,w.cell)])
    const reserved=new Set(this.goals.map(g=>index(world,g.cell)))
    for(const p of queue){
      if(queue.length>config.frontierLimit)break
      const i=index(world,p)
      for(const q of neighbors(world,p)){
        const k=index(world,q)
        if(!this.vision.known(q)){
          if(!this.s.jobs.spots.has(i)&&!reserved.has(i)&&!this.s.logistics?.entrance(p))return {col:p.col,row:p.row}
          continue
        }
        if(!seen.has(k)&&Number.isFinite(this.s.jobs.policy.cost(p,q))){seen.add(k);queue.push(q)}
      }
    }
  }
  dispatch(free:Worker[]){
    const {s}=this, {world}=this.vision
    for(const w of free){
      if(w.jobId||w.profession!=='explorer'||w.cargo)continue
      let g=this.goals.find(g=>!g.job&&g.retry<=s.tick)
      if(!g&&this.auto&&this.vision.fog&&s.tick>=this.next){
        this.next=s.tick+20
        const cell=this.frontier(w)
        if(cell){g={cell,automatic:true,retry:0,attempts:0};this.goals.push(g)}
      }
      if(!g)continue
      const target=g.cell
      // A destination may be on water. Approach along legal land and observe it from shore.
      let point:Cell|undefined,score=Infinity
      disk(world,target,config.vision.explorer,k=>{
        const p=world.tiles[k],d=distance(target,p)*1000+distance(w.cell,p)
        if(d<score&&s.jobs.policy.canStand(p)&&!s.jobs.spots.has(k)&&!s.logistics?.entrance(p)){
          point={col:p.col,row:p.row};score=d
        }
      })
      if(point){
        const job=s.jobs.add({kind:'move',cell:point},s.tick,4,w.owner)
        if(s.jobs.claim(job,w,s.tick)){g.job=job.id;continue}
        s.jobs.close(job,'cancelled')
      }
      this.retry(g)
    }
  }
  private retry(g:Goal){
    delete g.job
    g.retry=this.s.tick+config.retryTicks
    if(++g.attempts>=3){this.goals.splice(this.goals.indexOf(g),1);this.failed++}
  }
  release(j:Job,done:boolean){
    if(j.task.kind!=='move')return
    const g=this.goals.find(o=>o.job===j.id)
    if(!g)return
    if(done){this.goals.splice(this.goals.indexOf(g),1);this.completed++}
    else this.retry(g)
  }
}
