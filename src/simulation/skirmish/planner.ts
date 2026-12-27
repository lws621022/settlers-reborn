import {z} from 'zod'
import cfg from '../../data/skirmish.json'
import defs from '../../data/buildings.json'
import type {WorkerSystem} from '../workers/system'
import {distance,index,type Cell} from '../../world/hex'
import {disk} from '../territory/influence'
import type {Plan} from '../construction/placement'
import type {Unit} from '../military/model'
import {central} from '../military/capture'
import {nation,type Settings} from './settings'

const n=z.int().nonnegative()
export const mind=z.strictObject({
  random:n.max(4294967295),next:n,cycles:n,objective:z.string(),reason:z.string(),plan:z.string(),
  mode:z.enum(['prepare','muster','attack','defend','recover','hold']),until:n,launched:n,scouted:z.boolean(),
  lastChange:n,lastCount:n,idle:n,replans:n,reinforced:n,shortage:z.string(),needed:n,
  avoid:z.array(n).max(16),log:z.array(z.string().max(150)).max(16)
})
export type Brain=z.infer<typeof mind>
const rules=cfg.economy,tactics=cfg.tactics
export class Commander {
  readonly enabled:boolean
  state:Brain
  private readonly level
  private readonly style
  constructor(private s:WorkerSystem,options:Settings,private goal:Cell){
    this.enabled=options.auto||s.owner!==1
    this.level=cfg.difficulty[options.levels[s.owner-1]]
    this.style=options.equal?50:nation(options,s.owner).archerShare
    this.state={random:(options.seed^0x2519)>>>0,next:1,cycles:0,objective:'準備開局',reason:'評估領內資源',
      plan:'',mode:'prepare',until:0,launched:0,scouted:false,lastChange:0,lastCount:0,idle:0,
      replans:0,reinforced:0,shortage:'',needed:0,avoid:[],log:[]}
  }
  private note(objective:string,reason:string){
    const b=this.state
    if(b.objective===objective&&b.reason===reason)return
    b.objective=objective;b.reason=reason
    b.log.unshift(this.s.tick+' · '+objective+' · '+reason)
    b.log.length=Math.min(16,b.log.length)
  }
  private location(kind:Plan,goal:Cell){
    const s=this.s,f=s.frontier!,l=s.logistics!,w=s.changes.world
    const options:{pos:Cell;weight:number}[]=[]
    const owned=[...l.construction.sites.values()].map(v=>v.building).concat(s.hall)
    disk(w,goal,rules.searchRadius,k=>{
      if(!f.owned.has(k)||!f.vision.counts[k]||this.state.avoid.includes(k))return
      const t=w.tiles[k]
      if(w.resources.has(k)||!['grass','sand','forest'].includes(t.terrain))return
      let weight=distance(t,goal)*4+Number(owned.some(b=>distance(b,t)<3))*10+distance(s.hall,t)*.1
      if(kind==='lodge'||kind==='quarry'){
        let nearby=0
        disk(w,t,defs[kind].range,i=>{
          if(f.vision.counts[i]&&w.resources.get(i)?.kind===(kind==='lodge'?'tree':'stone'))nearby++
        })
        weight-=Math.min(12,nearby)*.25
      }
      options.push({pos:{col:t.col,row:t.row},weight})
    })
    return options.sort((a,b)=>a.weight-b.weight).find(o=>!l.construction.preview(kind,o.pos).reason)?.pos
  }
  private build(tick:number,space:number){
    const s=this.s,l=s.logistics!,c=l.construction,b=this.state,h=s.hall
    const plans=s.frontier!.clearance.plans
    const avoid=(p:Cell)=>{
      b.replans++;b.avoid.unshift(index(s.changes.world,p));b.avoid.length=Math.min(b.avoid.length,16)
    }
    if(plans.length){
      const p=plans[0]
      if(tick-p.since>rules.stuck){
        avoid(p.center);s.frontier!.clearance.cancel(p.center)
        this.note('改選工地','清場等待過久')
      }
      return
    }
    const sites=[...c.sites.values()],active=sites.filter(v=>v.state!=='Completed')
    const progress=c.completed+active.reduce((n,a)=>n+a.level+a.work+Object.values(a.materials.stock).reduce((v,t)=>v+t,0),0)
    if(progress!==b.lastCount){b.lastChange=tick;b.lastCount=progress}
    if(active.length&&tick-b.lastChange>rules.stuck){
      const first=active[0]
      c.request(first.building.id,'priority',2)
      b.lastChange=tick;b.replans++;b.idle++
      if(b.idle%tactics.maxRetries===0){
        avoid(first.building);c.request(first.building.id,'remove')
      }
      this.note('疏通工地','優先供應'+defs[first.building.kind].name)
    }
    if(active.length>=this.level.concurrent)return
    const has=(kind:string)=>sites.some(v=>v.building.kind===kind)
    const choices=cfg.layout.filter(([name])=>!has(String(name)))
    if(space<this.level.expansion&&!active.some(a=>a.building.kind==='depot'))choices.unshift(['depot',...rules.extraDepot])
    if(!choices.length){
      b.plan=''
      if(tick%3!==0||has('expansionOutpost'))return
      const low=l.stores.reduce((n,p)=>n+p.free('log')+p.free('stone'),0)<rules.deficit
      if(low||!l.industry.state.nodes.some(n=>n.known&&n.kind==='coal'&&n.left)){
        const dx=Math.sign(this.goal.col-h.col)
        choices.push(['expansionOutpost',dx*rules.outpost,0])
        if(!s.frontier!.exploration.goals.length)s.frontier!.exploration.command({type:'target',cell:{col:h.col+(rules.outpost+1)*dx,row:h.row}})
      }
    }
    for(const [name,x,y] of choices){
      const kind=name as Plan
      if(kind==='barracks'&&!has('armoury'))continue
      if(kind==='watchtower'&&!has('barracks'))continue
      const site=this.location(kind,{col:h.col+Number(x),row:h.row+Number(y)})
      if(!site)continue
      c.place(kind,site)
      b.plan=defs[kind].name+' '+site.col+', '+site.row
      this.note('施工',b.plan)
      return
    }
  }
  private manage(tick:number){
    const s=this.s,l=s.logistics!,pop=l.population!,v=this.state
    if(!v.cycles){
      pop.target('general',0);pop.target('geologist',1)
      for(const x of rules.surveyColumns)l.industry.request({col:s.hall.col+x,row:s.hall.row+rules.surveyRow})
    }
    if(l.industry.state.surveys.length>=rules.surveyColumns.length&&l.industry.state.surveys.every(q=>q.done)&&pop.targets.geologist)pop.target('geologist',0)
    const stores=l.stores,space=stores.reduce((n,p)=>n+p.available,0)
    const stock=(k:'stone'|'log'|'bread'|'plank')=>stores.reduce((v,p)=>v+p.free(k),0)
    const set=(role:'forester'|'quarrier'|'porter'|'builder',n:number)=>{if(pop.targets[role]!==n)pop.target(role,n)}
    const count=pop.counts()
    const strain=pop.added>=rules.growth&&count.general<2&&s.residents<rules.shortage
    set('porter',strain?rules.minHand:pop.added>=rules.growth?rules.maxHand:rules.minHand)
    set('builder',pop.added>=rules.growth?rules.minBuilders:rules.startBuilders)
    set('quarrier',stock('stone')>rules.stoneLimit?0:1)
    set('forester',stock('log')>rules.logLimit?1:3)
    if(l.shipping.active.size&&s.shippingRetries>v.replans+rules.stockRetry&&count.general>2){
      set('porter',rules.maxHand+1);v.replans=s.shippingRetries
    }
    v.shortage=space<this.level.expansion?'倉位':stock('plank')<rules.minPlank?'木板':!stock('bread')?'麵包':!count.general?'一般居民':''
    for(const [id,p] of l.production.plants){
      if(p.site.building.kind==='armoury'){
        const a=s.military!.data,want=a.queue.find(q=>!q.paused)
        const kind=want?want.role==='archer'?'makeBow':'forgeSword':l.ledger.processed.sword<2?'forgeSword':'makeBow'
        if(!p.switching&&kind!==p.recipe.id)l.production.request(id,'recipe',kind)
      }
      const priority=p.recipe.id==='saw'&&v.shortage==='木板'||p.recipe.id==='bake'&&v.shortage==='麵包'?2:0
      if(p.priority!==priority)l.production.request(id,'priority',priority)
    }
    if(tick>=this.level.scout&&!v.scouted&&count.general>1){
      s.frontier!.exploration.command({type:'target',cell:{...this.goal,col:this.goal.col+Math.sign(s.hall.col-this.goal.col)}})
      v.scouted=true
    }
    this.build(tick,space)
  }

  private danger(){
    const s=this.s,v=s.frontier!.vision,w=s.changes.world
    let seen:Cell|undefined
    disk(w,s.hall,rules.alert,k=>{
      if(!v.counts[k])return
      const a=s.traffic.occupants.get(k)
      if(a?.weapon&&a.owner!==s.owner)seen={...a.cell}
    })
    return seen
  }
  private orders(tick:number){
    const s=this.s,l=s.logistics!,m=s.military!,a=m.data,b=this.state,level=this.level
    const troops=a.units,enemy=this.danger(),base=s.hall
    const school=[...l.construction.sites.values()].find(v=>v.building.kind==='barracks'&&v.state==='Completed')?.building
    if(!school)return
    const target=Math.min(level.force+(enemy?tactics.reinforce:0),Math.max(0,s.residents-rules.reserve))
    b.needed=Math.max(0,target-troops.length-a.queue.length)
    const ready=l.population!.counts().general-a.queue.length-level.reserve+1
    if(b.needed&&ready>0&&a.queue.length<tactics.queue){
      const bows=troops.filter(u=>u.role==='archer').length+a.queue.filter(q=>q.role==='archer').length
      const role=bows<Math.round((troops.length+a.queue.length+1)*this.style/100)?'archer':'swordsman'
      m.command({type:'train',site:school.id,role})
      this.note('招募',role==='archer'?'補充遠射兵力':'補充近戰兵力')
    }
    const send=(list:Unit[],action:Unit['action'],p:Cell,target=0)=>{
      if(list.length)m.command({type:'march',ids:list.map(u=>u.id),action,target,formation:'square',cell:{col:p.col,row:p.row}})
    }
    if(!troops.length)return
    const post=m.post(central)!,tower=a.posts.find(p=>p.kind==='watchtower'&&p.owner===s.owner)
    if(enemy){
      if(b.mode!=='defend'||tick>=b.until){
        send(troops,'advance',enemy);b.mode='defend';b.until=tick+tactics.patrol
        this.note('回防','領內發現敵軍')
      }
      return
    }
    if(b.mode==='defend')b.mode='prepare'
    if(b.mode==='recover'&&tick<b.until)return
    if(b.mode==='attack'&&troops.length<=tactics.retreat&&post.owner!==s.owner&&a.fallen.length){
      send(troops,'retreat',base);b.mode='recover';b.until=tick+tactics.cooldown
      this.note('撤退','戰損過高，回城重整');return
    }
    // Both armies assemble at the same distance from the crossing, regardless of their barracks' orientation.
    if(tick>=level.launch-tactics.assemble&&tick<level.launch&&troops.length>=level.rearm){
      if(b.mode!=='muster'||troops.length>b.launched){
        const edge=this.goal.col+Math.sign(base.col-this.goal.col)*tactics.staging
        send(troops,'move',{col:edge,row:this.goal.row})
        b.launched=troops.length;b.mode='muster'
        this.note('集結','前往我方河谷出口，等待全隊到齊')
      }
      return
    }
    if(tick<level.launch||troops.length<level.rearm&&b.mode!=='attack'){
      const idle=troops.filter(u=>!u.station&&u.action==='guard')
      if(tower&&idle.length&&!troops.some(u=>u.station===tower.id))send(idle.splice(0,1),'enter',tower.cell,tower.id)
      if(!troops.some(u=>u.action==='patrol'))send(idle.slice(0,1),'patrol',{col:base.col+Math.sign(this.goal.col-base.col)*tactics.spacing,row:base.row})
      return
    }
    const hold=post.owner===s.owner,group=troops.filter(u=>!u.station||!hold)
    if(!hold&&(b.mode!=='attack'||troops.length>b.launched||tick>=b.until&&!troops.some(u=>u.target))){
      send(group,'advance',this.goal)
      b.launched=troops.length;b.mode='attack';b.until=tick+tactics.cooldown
      this.note('攻占中央','可出戰 '+group.length+' 人')
    }else if(hold&&(b.mode!=='hold'||group.length&&tick>=b.until)){
      send(group,'enter',this.goal,central);b.mode='hold';b.until=tick+tactics.cooldown
      this.note('守住堡壘','進駐並保護控制權')
    }
  }
  think(tick:number){
    const b=this.state
    if(tick<b.next)return
    b.random=(Math.imul(1664525,b.random)+1013904223)>>>0
    b.next=tick+this.level.period+b.random%tactics.stagger
    this.manage(tick);this.orders(tick);b.cycles++
    const a=this.s.military!.data
    b.reinforced=Math.max(0,a.trained.sword+a.trained.bow-this.level.force)
  }
}
