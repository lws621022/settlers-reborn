import cfg from '../../data/military.json'
import {disk} from '../territory/influence'
import type {WorkerSystem} from '../workers/system'
import type {MilitarySystem} from './system'
import type {World} from '../../world/model'
import {weapon} from './model'

// Red has a fixed homeland and a finite equipment roster, no workshops or common stock.
export function homeland(world:World){
  const cells=new Set<number>()
  disk(world,cfg.base,cfg.homeland,id=>{if(world.tiles[id].terrain!=='water')cells.add(id)})
  return cells
}
export function establish(s:WorkerSystem){
  s.changes.claim(new Map([...homeland(s.changes.world)].map(k=>[k,2])))
}
export class Factions {
  constructor(private m:MilitarySystem){}
  relation(a:number,b:number){
    const team=this.m.data.teams.find(t=>t.id===a)
    if(!a||!b||!team)return 'neutral'
    if(a===b)return 'ally'
    return team.hostile.includes(b)?'hostile':'neutral'
  }
  census(owner:number){
    const {s,data}=this.m,l=s.logistics!,f=s.frontier!
    const units=data.units.filter(u=>u.owner===owner)
    const dead=data.fallen.filter(u=>u.owner===owner)
    const port=l.stores.filter(p=>p.owner===owner)
    return {population:owner===s.owner?s.residents:units.length,military:units.length,fallen:dead.length,
      initial:owner===s.owner?l.population!.initial:owner===2?data.opponents:0,
      added:owner===s.owner?l.population!.added:0,stock:port.map(p=>({...p.stock})),
      equipment:units.map(u=>weapon(u.role)),lost:dead.map(u=>weapon(u.role)),
      land:f.domain(owner),control:[...f.control.values()].filter(t=>t===owner).length}
  }
}
