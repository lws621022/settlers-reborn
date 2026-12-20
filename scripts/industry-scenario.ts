import type { Game } from '../src/save/schema'
import { WorkerSystem } from '../src/simulation/workers/system'
import type { Plan } from '../src/simulation/construction/placement'
import { Logistics } from '../src/simulation/logistics/system'
import { Simulation } from '../src/simulation/systems'
import { generateWorld } from '../src/world/generate'
import { WorldChanges } from '../src/world/changes'
import { distance } from '../src/world/hex'
import cfg from '../src/data/industry.json'
import { districtCrew } from './district-crew'

export function basin(count = 20, district = false): Game {
  const world = generateWorld(cfg.seed, 3)
  const crew = new WorkerSystem(new WorldChanges(world), { count })
  new Logistics(crew, district ? districtCrew(count) : undefined)
  return { crew, simulation: new Simulation(world, [crew]) }
}

const order: [Plan, number, number][] = [
  ['mill', 67, 64],
  ['manor', 65, 69],
  ['nursery', 72, 69],
  ['farm', 59, 69],
  ['well', 60, 65],
  ['windmill', 57, 70],
  ['bakery', 59, 62],
  ['fishery', 56, 64],
  ['piggery', 62, 67],
  ['butchery', 63, 62],
  ['coalMine', 59, 59],
  ['ironMine', 64, 59],
  ['goldMine', 69, 59],
  ['ironWorks', 66, 61],
  ['goldWorks', 71, 61],
  ['smithy', 68, 67],
  ['armoury', 69, 70],
  ['depot', 60, 60],
  ['lodge', 71, 72],
]

// Keep the production chain but split early work over the lake, fields and eastern woods.
const districts: [Plan, number, number][] = [
  order[0],
  order[4],
  order[3],
  order[2],
  order[7],
  ['quarry', 69, 68],
  ['mill', 61, 73],
  order[18],
  ...order.slice(5, 7),
  ...order.slice(8, 18),
  ['well', 71, 65],
  ['farm', 66, 75],
  ['nursery', 57, 73],
]

/** Issue ordinary player commands, including work targets and recipe switches. */
export function industryOrders({ crew: s }: Game) {
  if (s.tick % 40 !== 1) return
  const l = s.logistics!,
    c = l.construction,
    pop = l.population!,
    initial = pop.initial
  if (s.tick === 1) {
    for (const col of [59, 64, 69]) l.industry.request({ col, row: 58 })
    pop.target('quarrier', 1)
    pop.target('general', 0)
    pop.target('geologist', 1)
    if (initial > 20) {
      pop.target('forester', 4)
      pop.target('builder', 8)
      pop.target('porter', Math.min(48, initial - 35))
    }
  }
  if (
    l.industry.state.surveys.length === 3 &&
    l.industry.state.surveys.every((o) => o.done) &&
    pop.targets.geologist
  )
    pop.target('geologist', 0)
  if (pop.added >= 12 && initial === 20 && pop.targets.porter !== 15) pop.target('porter', 15)
  const next = (initial > 20 ? districts : order)[c.sites.size]
  if (next && c.sites.size - c.completed < (initial > 20 ? 8 : 4)) {
    const [kind, col, row] = next
    const options = s.changes.world.tiles.filter(
      (t) =>
        t.owner === 1 &&
        distance(t, { col, row }) <= 5 &&
        s.changes.world.buildings.every((b) => distance(b, t) >= 3)
    )
    options.sort((a, b) => distance(a, { col, row }) - distance(b, { col, row }))
    const cell = options.find((t) => !c.preview(kind, t).reason)
    if (cell) c.place(kind, cell)
  }
  const ledger = l.ledger
  for (const [id, f] of l.production.plants) {
    if (f.recipe.building === 'smithy') {
      if (f.recipe.id !== 'pickaxe') l.production.request(id, 'recipe', 'pickaxe')
      if (f.site.batches >= 4 && !f.paused) l.production.request(id, 'pause')
    }
    if (f.recipe.id === 'forgeSword' && !f.switching && ledger.processed.sword)
      l.production.request(id, 'recipe', 'makeBow')
  }
}
