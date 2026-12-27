import { distance, index, neighbors, type Cell } from '../../world/hex'
import type { WorkerSystem } from '../workers/system'
import config from '../../data/territory.json'
import type { Plan } from '../construction/placement'
import { blueprint } from '../construction/placement'
export interface PendingSite { kind:Plan; center:Cell; since:number; cancel?:boolean }

export class Clearance {
  readonly plans:PendingSite[]=[]
  readonly held=new Set<number>()
  constructor(private s:WorkerSystem){}
  cancel(center:Cell){
    const p=this.plans.find(p=>!distance(p.center,center))
    if(p)p.cancel=true
  }
  refresh(){
    this.held.clear()
    for(const p of this.plans){
      const b=blueprint(p.kind,p.center,0)
      for(const t of b.footprint.concat(b.entrances))this.held.add(index(this.s.changes.world,t))
    }
  }
  /** Shift the vacancy inwards one legal step. No two-way swaps into the plot. */
  private relay(start:Cell){
    const {changes:{world},jobs,traffic,tick}=this.s
    const queue=[start],seen=new Set([index(world,start)])
    for(const p of queue){
      const a=traffic.occupants.get(index(world,p))
      if(!a||a.owner!==this.s.owner||a.duty||a.jobId||a.next||a.cargo||a.state!=='SeekingJob'||this.s.pending(a)||this.s.logistics?.shipping.get(a))continue
      for(const q of neighbors(world,p)){
        const k=index(world,q)
        if(seen.has(k)||distance(start,q)>config.relayRadius||!Number.isFinite(jobs.policy.cost(p,q)))continue
        seen.add(k)
        if(!traffic.free(q)){queue.push(q);continue}
        if(this.held.has(k)||jobs.spots.has(k)||world.goods.has(k)||this.s.logistics?.entrance(q))continue
        const j=jobs.add({kind:'move',cell:q},tick,9,a.owner)
        if(jobs.claim(j,a,tick))return true
        jobs.close(j,'cancelled')
      }
    }
    return false
  }
  // Vacate via ordinary jobs and movement. A busy worker keeps their task and payload.
  dispatch(){
    const {s}=this,{changes:{world},jobs,tick,traffic}=s
    const crowded=s.workers.length>=config.crowd
    if(!this.plans.length&&tick%20!==0)return
    const doors=world.buildings.filter(b=>b.owner===s.owner).flatMap(b=>b.entrances)
    const nearby=(p:Cell)=>doors.some(e=>distance(e,p)<=1)
    let left=config.clearBudget
    for(const w of s.workers){
      if(!left)break
      if(w.duty||w.jobId||w.cargo||w.next||s.pending(w)||w.state!=='SeekingJob'||s.logistics?.shipping.get(w))continue
      const blocked=this.held.has(index(world,w.cell))
      if(!blocked&&(!crowded||!nearby(w.cell)||tick-w.lastJob<40))continue
      if(blocked&&tick%config.relayInterval===0&&this.relay(w.cell)){left--; continue}
      const queue=[w.cell],seen=new Set([index(world,w.cell)])
      for(const p of queue){
        const id=index(world,p)
        if(!this.held.has(id)&&!jobs.spots.has(id)&&!world.goods.has(id)&&traffic.free(p)&&!nearby(p)){
          const j=jobs.add({kind:'move',cell:{col:p.col,row:p.row}},tick,blocked?9:0,w.owner)
          if(!jobs.claim(j,w,tick))jobs.close(j,'cancelled')
          else left--
          break
        }
        for(const q of neighbors(world,p)){
          const k=index(world,q)
          if(!seen.has(k)&&(!blocked||traffic.free(q))&&distance(q,w.cell)<=config.idleRadius&&Number.isFinite(jobs.policy.cost(p,q))){
            seen.add(k);queue.push(q)
          }
        }
      }
    }
  }
}
