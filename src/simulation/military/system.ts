import cfg from '../../data/military.json'
import defs from '../../data/buildings.json'
import {distance,index,inBounds,type Cell} from '../../world/hex'
import type {WorkerSystem} from '../workers/system'
import type {Worker} from '../workers/model'
import {VisionSystem} from '../territory/vision'
import {initial,point,weapon,type Post,type Army,type Unit,type Role,type Command} from './model'
import {addPost,occupy,control} from './capture'
import {Recruitment} from './recruitment'
import {act,resolve,canSee} from './combat'
import {formation,spot} from './formation'

export class MilitarySystem {
  readonly red:VisionSystem
  readonly units=new Map<number,Unit>()
  readonly school=new Recruitment(this)
  enemyCount=0
  lastMs=0
  constructor(readonly s:WorkerSystem,readonly data:Army=initial('peace')){
    this.red=new VisionSystem(s.changes.world,true,2)
    s.military=this
    s.traffic.yieldable=w=>{
      if(!w.duty)return true
      const u=this.units.get(w.id)
      return u?!u.inside&&!u.target:!this.data.queue.some(q=>q.resident===w.id&&q.work>0&&q.spot&&!distance(q.spot,w.cell))
    }
    for(const u of data.units){
      this.units.set(u.id,u)
      const w=s.person(u.id)!
      w.duty=true;w.weapon=weapon(u.role)
      if(w.owner===2)this.enemyCount++
    }
    for(const q of data.queue)if(q.resident)s.person(q.resident)!.duty=true
    this.red.update(s)
    s.coordinated=s.residents>=80
    control(this)
  }
  checkpoint(){return {data:this.data,memory:[...this.red.memory.values()],visible:this.red.visible}}
  eye(team:number){return team===1?this.s.frontier!.vision:this.red}
  hostile(a:number,b:number){return this.data.teams[a].hostile.includes(b)}
  stats(owner:number){
    const units=this.data.units.filter(u=>u.owner===owner)
    return {population:owner===1?this.s.residents:units.length,military:units.length,
      stock:owner===1?this.s.logistics!.stores.filter(p=>p.owner===1).map(p=>p.stock):[],
      equipment:units.map(u=>weapon(u.role)),land:owner===1?this.s.frontier!.owned:new Set<number>(),
      control:[...(this.s.frontier?.control??[])].filter(([,t])=>t===owner).length}
  }
  post(id:number){return this.data.posts.find(p=>p.id===id)}
  range(p:Post){return cfg[p.kind].vision}
  sight(id:number){const u=this.units.get(id);return u?cfg.units[u.role].sight:undefined}
  removal(id:number){
    const p=this.post(id)
    return p&&(p.owner!==1||p.captor||p.contested||this.data.units.some(u=>u.station===id))?'據點受爭奪或仍有駐軍':''
  }
  retire(id:number){
    for(const q of [...this.data.queue])if(q.site===id)this.school.release(q)
    this.data.rallies=this.data.rallies.filter(r=>r.site!==id)
    this.data.posts=this.data.posts.filter(p=>p.id!==id)
    control(this)
  }
  enlist(w:Worker,role:Role){
    if(w.weapon||w.profession!=='general'||w.cargo||w.tool)throw Error('重複招募或資格不符')
    w.duty=true;w.weapon=weapon(role);w.speed=cfg.units[role].speed
    const u:Unit={id:w.id,owner:w.owner,role,hp:cfg.units[role].hp,state:'Idle',action:'guard',station:0,
      dest:point(w.cell),origin:point(w.cell),anchor:point(w.cell),inside:false,ready:0,target:0,lastShot:0,hit:0,wave:0,acted:0}
    if(w.owner===2){this.enemyCount++;this.data.opponents++}
    this.units.set(u.id,u);this.data.units.push(u)
    return u
  }
  kill(u:Unit){
    const {s,data:d}=this,w=s.person(u.id)!
    d.fallen.push({id:u.id,owner:u.owner,cell:point(w.cell),tick:s.tick,role:u.role,direction:w.direction,state:'Dead'})
    if(u.owner===2)this.enemyCount--
    else d.losses[weapon(u.role)]++
    s.casualty(w)
    this.units.delete(u.id)
    d.units.splice(d.units.indexOf(u),1)
    for(const other of d.units)if(other.target===u.id){
      other.target=0
      if(other.action==='attack')other.action='guard'
      s.releaseMarch(s.person(other.id)!)
    }
    for(const g of d.groups)if(g.includes(u.id))g.splice(g.indexOf(u.id),1)
  }
  walk(w:Worker,p:Cell){
    if(!this.s.pending(w)&&!w.jobId&&!w.next&&distance(w.cell,p))this.s.order(w,{kind:'move',cell:point(p)})
  }
  march(list:Unit[],action:Unit['action'],p:Cell,shape:'line'|'square',target:number){
    const {s}=this,world=s.changes.world
    if(!inBounds(world,p))return
    const used=new Set<number>(),post=this.post(target)
    if(action==='enter'&&post)for(const u of this.data.units)if(u.station===target)used.add(index(world,u.dest))
    for(const [i,u] of list.entries()){
      const w=s.person(u.id)!
      if(action==='attack'&&!canSee(this,u,target))continue
      if(action==='enter'&&(!post||post.owner!==u.owner||used.size>=defs[post.kind].military))continue
      const center=action==='enter'?post!.cell:action==='retreat'?world.buildings[0]:['guard','stop'].includes(action)?w.cell:p
      const dest=action==='enter'?spot(s,center,cfg.radius,used,u.id,w.cell):
        ['guard','stop','attack'].includes(action)?point(w.cell):spot(s,formation(center,i,list.length,shape),6,used,u.id)
      if(!dest)continue
      s.releaseMarch(w)
      Object.assign(u,{action:action==='leave'?'move':action,station:action==='enter'?target:0,inside:false,
        dest,origin:point(w.cell),anchor:point(w.cell),target:action==='attack'?target:0,state:'Idle',acted:0})
    }
  }
  command(c:Command){this.data.orders.push(structuredClone(c))}
  activate(b:import('../../world/model').Building){
    if((b.kind==='frontierFort'||b.kind==='watchtower')&&!this.post(b.id))
      addPost(this,{id:b.id,kind:b.kind,owner:b.owner},b)
  }
  before(){
    const t=performance.now(),{data:d}=this
    for(const c of d.orders){
      if(c.type==='march'||c.type==='group'){
        const us=[...new Set(c.ids)].map(id=>this.units.get(id)).filter((u):u is Unit=>u?.owner===1)
        if(c.type==='group')d.groups[c.slot]=us.map(u=>u.id)
        else this.march(us,c.action,c.cell,c.formation,c.target)
      }else this.school.order(c)
    }
    d.orders=[]
    this.school.update()
    for(const u of d.units)act(this,u)
    this.lastMs=performance.now()-t
  }
  after(){
    const start=performance.now()
    this.s.frontier!.vision.update(this.s)
    this.red.update(this.s)
    resolve(this)
    occupy(this)
    this.red.update(this.s)
    this.red.changed.clear()
    this.lastMs+=performance.now()-start
  }
}
