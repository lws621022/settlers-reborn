import { TerritorySystem } from './territory/system'
import type { Game } from '../save/schema'
import type { DraftWorld, Mode, Allowance } from '../world/atlas'
import { validateMap } from '../world/validate-map'
import { neighbors } from '../world/hex'
import { WorldChanges } from '../world/changes'
import { WorkerSystem } from './workers/system'
import { Simulation } from './systems'
import { Logistics } from './logistics/system'
import { sum, supported, quantities } from './logistics/inventory'
import type { Profession } from './workers/model'
import cfg from '../data/atlas.json'
import rules from '../data/logistics.json'
import workers from '../data/workers.json'

export interface Opening extends Mode {
  fog?: boolean
  population: number
  supplies: Allowance
}
export function startRegion(
  draft: DraftWorld,
  opening: Opening,
  staff?: Partial<Record<Profession, number>>
): Game {
  const { free, fast, unlimited, outside } = opening
  const bad = validateMap(draft).find((i) => i.level === 'error')
  if (bad) throw Error(bad.message)
  const count = free ? opening.population : workers.count
  if (!Number.isInteger(count) || count < 1 || count > workers.maxCount) throw Error('人口須介於 1 至 1000')
  const supplies = free ? opening.supplies : cfg.opening
  if (
    Object.entries(supplies).some(([k, v]) => !supported(k) || !Number.isSafeInteger(v) || v < 0) ||
    sum(quantities(supplies)) > rules.warehouseCapacity
  )
    throw Error('物資必須為非負整數且不得超過倉庫容量')
  const w = structuredClone(draft)
  const c = w.atlas.starts[0]
  w.atlas.mode = { free, fast: free && fast, unlimited: free && unlimited, outside: free && outside }
  const changes = new WorldChanges(w)
  changes.addBuilding({
    ...c,
    id: 1,
    owner: 1,
    kind: 'hall',
    footprint: [c, ...neighbors(w, c)],
    entrances: [{ col: c.col, row: c.row + 2 }],
  })
  const crew = new WorkerSystem(changes,{count},undefined,undefined,opening.fog!==undefined)
  if (!crew.workers.length) {
    crew.destroy()
    throw Error('沒有合法出生格')
  }
  new Logistics(crew, staff, true, false, supplies)
  if(opening.fog!==undefined)new TerritorySystem(crew,opening.fog)
  return { crew, simulation: new Simulation(w, [crew]) }
}
