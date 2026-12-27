import {Match} from '../simulation/skirmish/match'
import type {FactionState} from './schema'
import {MilitarySystem} from '../simulation/military/system'
import {auditArmy} from './military'
import { TerritorySystem } from '../simulation/territory/system'
import { WorldChanges } from '../world/changes'
import { index } from '../world/hex'
import type { World } from '../world/model'
import { loadMap } from '../core/records'
import { Worker } from '../simulation/workers/model'
import { WorkerSystem } from '../simulation/workers/system'
import { Logistics } from '../simulation/logistics/system'
import { Simulation } from '../simulation/systems'
import type { Game, SimulationState } from './schema'
import { validateState, audit } from './validation'

/** Build new objects in dependency order. The caller swaps sessions only after all checks pass. */
export function restore(input: SimulationState): Game {
  const state=validateState(input)
  const {world:v,clock,skirmish}=state
  const { width, height, seed, generatorVersion, buildings } = v
  const world: World = {
    width,
    height,
    seed,
    generatorVersion,
    buildings,
    ...(v.atlas ? { atlas: v.atlas } : {}),
    tiles: v.tiles.map(([terrain, elevation, h, slope, moisture, owner], i) => ({
      col: i % width,
      row: Math.floor(i / width),
      terrain,
      elevation,
      height: h,
      slope,
      moisture,
      owner,
    })),
    resources: loadMap(
      new Map(),
      v.resources.map((r) => [r.id, r] as const)
    ),
    goods: loadMap(
      new Map(),
      v.goods.map((p) => [index(v, p), p] as const)
    ),
    barriers: new Set(v.barriers),
  }
  const changes = new WorldChanges(world)
  changes.resume(v.changes)
  function hydrate({crew:data,military,frontier,logistics}:FactionState,owner:number,shared?:WorkerSystem){
    const workers = data.workers.map((w) => Object.assign(new Worker(w.id, w.owner, w.home, w.speed), w))
    const crew = new WorkerSystem(changes,data.config,workers,undefined,false,owner,shared)
    crew.resume(data)
    Logistics.resume(crew, logistics)
    if(frontier){
      const f=new TerritorySystem(crew,frontier.fog)
      if(military){
        const m=new MilitarySystem(crew,military.data)
        if(!skirmish)m.red.restore(military.memory,military.visible)
        f.vision.update(crew)
      }
      f.resume(frontier)
    }else if(military)throw Error('軍事系統缺少視野')
    else if(buildings.some(b=>b.kind==='expansionOutpost')||workers.some(w=>w.profession==='explorer'))throw Error('缺少領土資料')
    return crew
  }
  const crew=hydrate(state,1)
  const match=skirmish&&new Match(skirmish.options,crew,hydrate(skirmish.second,2,crew))
  if(match&&skirmish){
    match.firstContact=skirmish.firstContact
    match.outcomeTick=skirmish.outcomeTick
    match.minds.forEach((bot,i)=>bot.state=skirmish.minds[i])
  }
  const simulation=new Simulation(world,[match??crew])
  simulation.resume(clock)
  for(const side of match?.players??[crew]){
    auditArmy(side)
    audit(side)
    side.logistics!.industry.audit()
  }
  return {crew,simulation}
}
