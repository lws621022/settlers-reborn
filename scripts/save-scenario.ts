import { generateWorld } from '../src/world/generate'
import { WorldChanges } from '../src/world/changes'
import { WorkerSystem } from '../src/simulation/workers/system'
import { Logistics } from '../src/simulation/logistics/system'
import { Simulation } from '../src/simulation/systems'
import type { Game } from '../src/save/schema'
import { schedule } from './construction-scenario'
import type { Plan } from '../src/simulation/construction/placement'

export function startGame(count = 20, version = 2, pathBudget = 20): Game {
  const world = generateWorld(240618, version)
  const crew = new WorkerSystem(new WorldChanges(world), { count, pathBudget })
  new Logistics(crew)
  return { crew, simulation: new Simulation(world, [crew]) }
}

// Observable state alone determines the next command, even across a full teardown.
const order: Plan[] = [
  'mill',
  'nursery',
  'villa',
  'farm',
  'well',
  'windmill',
  'bakery',
  'smithy',
  'depot',
  'farm',
  'windmill',
  'bakery',
  'house',
  'depot',
  'depot',
  'depot',
]
export function orders(game: Game) {
  const s = game.crew,
    l = s.logistics!,
    c = l.construction,
    pop = l.population
  if (!pop || s.tick % 40 !== 1) return
  const k = order[c.sites.size]
  if (k && c.sites.size - c.completed < 3 && (c.sites.size < 13 || c.completed >= 13)) {
    if (!schedule(l, k, 4) && !schedule(l, k, 3)) schedule(l, k, 2)
  }
  if (pop.added >= 4 && pop.targets.quarrier !== 1) {
    pop.target('farmer', 2)
    pop.target('quarrier', 1)
    pop.target('forester', 1)
    pop.target('porter', 14)
  }
  for (const [id, f] of l.production.plants)
    if (f.site.building.kind === 'smithy') {
      if (f.recipe.id !== 'sickle') {
        l.production.request(id, 'recipe', 'sickle')
        l.production.request(id, 'priority', 2)
      }
      if (f.site.batches >= 2 && !f.paused) l.production.request(id, 'pause')
    }
}
export function run(game: Game, ticks: number) {
  while (ticks-- > 0) {
    game.simulation.advance(0.05)
    orders(game)
  }
}
