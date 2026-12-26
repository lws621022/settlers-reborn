import {establish} from './factions'
import cfg from '../../data/military.json'
import {generateWorld} from '../../world/generate'
import {slopeAt} from '../../world/terrain'
import {distance,index} from '../../world/hex'
import {WorldChanges} from '../../world/changes'
import {WorkerSystem} from '../workers/system'
import {Logistics} from '../logistics/system'
import {TerritorySystem} from '../territory/system'
import {Simulation} from '../systems'
import {MilitarySystem} from './system'
import {initial,type Role} from './model'
import {addPost,central,redoubt} from './capture'
import {spot} from './formation'

// Authored extension of the industrial basin, before the world is published.
export function twinRivers(){
  const world=generateWorld(808,3)
  for(const t of world.tiles){
    const {col:x,row:y}=t
    // A permanent woodland cut connects the market to the fords, even before the first harvest.
    if(x>=73&&x<76&&y>=63&&y<=67)world.resources.delete(index(world,t))
    if(x<76)continue
    const river=Math.min(Math.abs(x-83-Math.round(2*Math.sin(y/6))),Math.abs(x-96-Math.round(2*Math.cos(y/5))))
    if(x<80&&(y<61||y>68))continue
    if(x>114)continue
    if(y>=55&&y<=75||river<=2){
      const wet=river<=1&&(y<61||y>69)
      t.elevation=wet?-1:2.8
      t.height=Math.max(t.elevation,0)
      t.terrain=wet?'water':river===2&&(y<61||y>69)?'sand':'grass'
      if(wet)t.owner=null
      world.resources.delete(index(world,t))
    }
  }
  for(const t of world.tiles)t.slope=slopeAt(world,t)
  return world
}
export function deploy(m:MilitarySystem,role:Role,wave=0){
  const p=spot(m.s,cfg.base,20)
  if(!p)return
  const u=m.enlist(m.s.opponent(1000001+m.data.opponents,p),role)
  u.wave=wave
  return u
}
export function trial(mode:'trial'|'quick'|'scale'='trial',count=mode==='trial'?20:26){
  const world=twinRivers(),changes=new WorldChanges(world)
  for(const cell of [cfg.objective,cfg.base])changes.setBarrier(cell,true)
  const crew=new WorkerSystem(changes,{count},undefined,undefined,count>=80)
  const l=new Logistics(crew,mode==='trial'?undefined:{general:count-18,porter:10,builder:4,forester:2,quarrier:2})
  new TerritorySystem(crew,true)
  establish(crew)
  const m=new MilitarySystem(crew,initial(mode))
  addPost(m,{id:central,owner:0,kind:'frontierFort'},cfg.objective,true)
  addPost(m,{id:redoubt,owner:2,kind:'frontierFort'},cfg.base,true)
  m.data.begin=mode==='trial'?cfg.preparation:10000000
  if(mode!=='scale'){
    for(const r of cfg.enemy.guards){
      const u=deploy(m,r as Role)!
      m.march([u],'enter',cfg.base,'square',redoubt)
    }
    for(const r of cfg.enemy.patrol)m.march([deploy(m,r as Role)!],'patrol',{col:96,row:65},'square',0)
    cfg.enemy.waves.forEach((wave,i)=>wave.forEach(r=>deploy(m,r as Role,i+1)))
  }
  m.red.update(crew)
  if(mode!=='trial'){
    for(const [k,v] of Object.entries(cfg.quick)){
      const kind=k as keyof typeof cfg.quick
      l.stores[0].stock[kind]+=v;l.ledger.initial[kind]+=v
    }
    l.ledger.verify()
  }
  return {crew,simulation:new Simulation(world,[crew])}
}
export function site(s:WorkerSystem,kind:'barracks'|'watchtower'|'frontierFort',col=68,row=65){
  const c=s.logistics!.construction,goal={col,row}
  const t=s.changes.world.tiles.filter(p=>p.owner===1&&distance(p,goal)<=8)
    .sort((a,b)=>distance(a,goal)-distance(b,goal)).find(p=>!c.preview(kind,p).reason)
  if(t)c.place(kind,t)
  return !!t
}
export function drill(s:WorkerSystem,n=6){
  const m=s.military!,l=s.logistics!,d=m.data
  const barracks=s.changes.world.buildings.find(b=>b.kind==='barracks')
  if(s.tick%40===0){
    if(!barracks)site(s,'barracks')
    else if(!barracks.stage&&!d.serial){
      for(let i=0;i<n;i++)m.command({type:'train',site:barracks.id,role:i%2?'archer':'swordsman'})
    }
    if(!s.changes.world.buildings.some(b=>b.kind==='watchtower'))site(s,'watchtower',70,62)
    if(!s.changes.world.buildings.some(b=>b.kind==='frontierFort'))site(s,'frontierFort',72,66)
  }
  const done=d.trained.sword+d.trained.bow>=n&&l.construction.completed>=3
  if(done&&d.begin===10000000)d.begin=s.tick+cfg.quickPreparation
  return done
}
