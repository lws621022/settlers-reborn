import cfg from '../../data/military.json'
import {distance,index} from '../../world/hex'
import type {Warehouse} from '../logistics/inventory'
import type {Worker} from '../workers/model'
import type {MilitarySystem} from './system'
import {weapon,type Army,type Command} from './model'
import {spot} from './formation'

export function availableCitizen(m:MilitarySystem,w:Worker){
  return w.owner===m.s.owner&&!w.duty&&w.profession==='general'&&!w.tool&&!w.cargo&&!w.next&&!w.jobId&&
    !m.s.hasOrder(w)&&!m.s.pending(w)&&!m.s.logistics!.shipping.get(w)
}
// A reorder must leave room for the first active trainee's weapon even when all
// eight receipt slots had been assigned to the other weapon.
export function quota(queue:Army['queue'],kind:'sword'|'bow'){
  const next=queue.find(q=>!q.paused&&q.resident)
  const cap=cfg.input-Number(!!next&&weapon(next.role)!==kind)
  return Math.min(cap,queue.filter(q=>q.resident&&weapon(q.role)===kind).length)
}
export class Recruitment {
  constructor(readonly m:MilitarySystem){}
  private get l(){return this.m.s.logistics!}
  private port(id:number,kind='input'){
    return this.l.ports.find(p=>p.building.id===id&&p.port===kind&&p.active)
  }
  release(q:Army['queue'][number]){
    const {s,data}=this.m,w=s.person(q.resident)
    if(w){s.releaseMarch(w);w.duty=false}
    data.queue.splice(data.queue.indexOf(q),1)
    const input=this.port(q.site)
    if(input)this.l.shipping.unlink(input)
  }
  order(c:Exclude<Command,{type:'march'|'group'}>){
    const {data:d,s}=this.m
    if(c.type==='train'||c.type==='rally'){
      const school=this.port(c.site)
      if(school?.owner!==s.owner||school.building.kind!=='barracks')return
      if(c.type==='rally'){
        if(!s.jobs.policy.canStand(c.cell))return
        d.rallies=d.rallies.filter(r=>r.site!==c.site)
        d.rallies.push({site:c.site,cell:c.cell})
      }else d.queue.push({id:++d.serial,role:c.role,site:c.site,resident:0,work:0,spot:null,paused:false})
      return
    }
    if(!('order' in c))return
    const q=d.queue.find(a=>a.id===c.order)
    if(!q)return
    if(c.type==='cancel')this.release(q)
    else if(c.type==='first'){d.queue.splice(d.queue.indexOf(q),1);d.queue.unshift(q)}
    else q.paused=!q.paused
  }
  private supply(p:Warehouse,queue:Army['queue']){
    for(const k of ['sword','bow'] as const){
      const limit=quota(queue,k)
      if(p.limit[k]===limit)continue
      if(p.incoming(k)&&p.stock[k]+p.incoming(k)>limit)this.l.shipping.unlink(p)
      p.limit[k]=limit
      const extra=Math.max(0,p.stock[k]-limit)
      if(!extra)continue
      const out=this.port(p.building.id,'output')!
      p.stock[k]-=extra
      out.stock[k]+=extra
      out.capacity=Math.max(out.capacity,out.stock.sword+out.stock.bow)
      this.l.shipping.invalidate()
    }
  }
  update(){
    const {data:d,s}=this.m
    const held=new Set(d.queue.flatMap(q=>q.spot?[index(s.changes.world,q.spot)]:[]))
    for(const p of this.l.ports){
      if(!p.active||p.port!=='input'||p.building.kind!=='barracks')continue
      const b=p.building,queue=d.queue.filter(q=>q.site===b.id)
      for(const q of queue){
        if(q.resident||q.paused)continue
        const cell=spot(s,b,2,held)
        if(!cell)break
        const w=s.workers.filter(v=>availableCitizen(this.m,v)).sort((a,b)=>distance(a.cell,cell)-distance(b.cell,cell))[0]
        if(!w)break
        q.resident=w.id;w.duty=true;q.spot=cell
      }
      this.supply(p,queue)
      const q=queue.find(a=>!a.paused&&a.resident)
      if(!q)continue
      const w=s.person(q.resident)!,k=weapon(q.role)
      if(!q.spot||!s.jobs.policy.canStand(q.spot))q.spot=spot(s,b,2,held,w.id)??null
      if(!q.spot)continue
      if(distance(w.cell,q.spot)){this.m.walk(w,q.spot);continue}
      if(w.next||!p.stock[k]||++q.work<cfg.units[q.role].training)continue
      s.releaseMarch(w)
      p.stock[k]--
      this.supply(p,queue.filter(a=>a!==q))
      d.trained[k]++
      d.queue.splice(d.queue.indexOf(q),1)
      const u=this.m.enlist(w,q.role)
      const rally=d.rallies.find(r=>r.site===b.id)?.cell??{col:b.col+3,row:b.row+2}
      this.m.march([u],'move',rally,'square',0)
      this.l.ledger.verify()
    }
  }
}
