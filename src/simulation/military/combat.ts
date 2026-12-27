import cfg from '../../data/military.json'
import {distance,neighbor,type Cell} from '../../world/hex'
import {disk} from '../territory/influence'
import type {MilitarySystem} from './system'
import {point,type Unit} from './model'
import {spot} from './formation'

function acquire(m:MilitarySystem,u:Unit,cell:Cell,r:number){
  const s=m.s,eye=m.eye(u.owner)
  let pick=0,best=r+1
  disk(s.changes.world,cell,r,k=>{
    if(eye.fog&&!eye.counts[k])return
    const w=s.traffic.occupants.get(k)
    if(!w?.weapon||!m.hostile(u.owner,w.owner)||!eye.live(w.cell))return
    const d=distance(cell,w.cell)
    if(d<best||(d===best&&w.id<pick)){best=d;pick=w.id}
  })
  return pick
}
export function canSee(m:MilitarySystem,u:Unit,id:number){
  const w=m.soldier(id)
  return !!w?.weapon&&m.hostile(u.owner,w.owner)&&m.eye(u.owner).live(w.cell)
}
export function reach(u:Unit){return cfg.units[u.role].range+(u.inside&&u.role==='archer'?cfg.arrowBonus:0)}
export function act(m:MilitarySystem,u:Unit){
  const {s}=m,w=s.person(u.id)!,p=w.cell
  if(u.wave){
    if(s.tick<m.data.begin+(u.wave-1)*cfg.enemy.interval)return
    u.wave=0
    m.march([u],'advance',cfg.objective,'square',0)
  }
  if(w.next)return
  if(u.station&&!distance(p,u.dest))u.inside=true
  const range=reach(u),fixed=u.inside||u.action==='guard'||u.action==='stop'
  if(u.target&&(!canSee(m,u,u.target)||distance(u.anchor,p)>cfg.pursuit||
    (fixed&&distance(p,m.soldier(u.target)!.cell)>range))){
    u.target=0
    if(u.action==='attack')u.action='move'
    s.releaseMarch(w)
  }
  if(!u.target&&!['stop','move','retreat'].includes(u.action)&&(s.tick+u.id)%5===0){
    u.target=acquire(m,u,p,fixed?range:cfg.units[u.role].sight)
    if(u.target)u.anchor=point(p)
  }
  if(u.target){
    const enemy=m.soldier(u.target)!.cell
    if(distance(p,enemy)<=range){
      if(w.jobId||s.pending(w))s.releaseMarch(w)
      u.state=s.tick>=u.ready?'Attacking':'Cooldown'
      return
    }
    u.state='Pursuing'
    if(!w.target||distance(w.target,enemy)>range){
      if(u.acted>s.tick)return
      const goal=spot(s,enemy,range,new Set(),w.id,p)
      if(goal){s.releaseMarch(w);m.walk(w,goal)}
      u.acted=s.tick+9
    }
    return
  }
  if(fixed){u.state=u.inside?'Garrisoned':u.action==='stop'?'Idle':'Guarding';return}
  if(!distance(p,u.dest)){
    if(u.action==='patrol')[u.dest,u.origin]=[u.origin,u.dest]
    else {
      if(u.action==='move'||u.action==='retreat')u.action='guard'
      u.state='Guarding'
      return
    }
  }
  u.state=u.action==='retreat'?'Retreating':u.action==='patrol'?'Patrolling':'Moving'
  m.walk(w,u.dest)
}

// Same-tick strikes see the same living set. Commit casualties after all ordered damage.
export function resolve(m:MilitarySystem){
  const {s,data:d}=m
  d.shots=d.shots.filter(a=>s.tick-a.tick<9)
  const damage=new Map<Unit,number>()
  for(const u of [...m.field].sort((a,b)=>a.id-b.id)){
    if(u.state!=='Attacking'||u.ready>s.tick||!canSee(m,u,u.target))continue
    const w=m.soldier(u.id)!,to=m.soldier(u.target)!.cell,v=m.unit(u.target)!
    if(w.next||distance(w.cell,to)>reach(u))continue
    const def=cfg.units[u.role]
    let best=Infinity
    for(let i=0;i<6;i++){
      const dist=distance(neighbor(w.cell,i),to)
      if(dist<best){best=dist;w.direction=i}
    }
    if(u.role==='archer')d.shots.push({from:point(w.cell),to:point(to),tick:s.tick})
    u.ready=s.tick+def.cooldown
    u.lastShot=s.tick
    u.state='Cooldown'
    d.hits++
    const strike=u.role==='archer'?s.match?.modifier(u.owner,'archerDamage')??0:0
    const block=v.role==='swordsman'?s.match?.modifier(v.owner,'swordArmour')??0:0
    damage.set(v,(damage.get(v)??0)+Math.max(1,def.damage+strike-block-cfg.units[v.role].armour-(v.inside?cfg.defenceBonus:0)))
  }
  for(const [v,n] of damage){
    v.hit=s.tick
    v.hp-=n
    if(v.hp<=0)(m.units.has(v.id)?m:m.rival!).kill(v)
  }
}
