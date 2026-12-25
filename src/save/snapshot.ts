import { pick } from '../core/records'
import {
  gameVersion,
  schemaVersion,
  type Draft,
  type Game,
  type SimulationState,
  type ViewState,
  type SaveInfo,
} from './schema'

export function capture({ simulation, crew }: Game): SimulationState {
  const clock = simulation.checkpoint()
  const { changes, logistics } = crew,
    { world } = changes
  if (!logistics || clock.tick !== crew.tick || simulation.world !== world) throw Error('模擬尚未同步')
  logistics.ledger.verify(false)
  logistics.population?.verify(false)
  logistics.shipping.audit()
  logistics.industry.audit()
  // Select only simulation records. No references escape the synchronous boundary.
  const data: SimulationState = {
    military:crew.military?.checkpoint()??null,
    frontier:crew.frontier?.checkpoint()??null,
    player: { id: 1 },
    clock,
    world: {
      ...pick(world, 'width', 'height', 'seed', 'generatorVersion', 'buildings'),
      ...(world.atlas ? { atlas: world.atlas } : {}),
      tiles: world.tiles.map((t) => [t.terrain, t.elevation, t.height, t.slope, t.moisture, t.owner]),
      resources: [...world.resources.values()],
      goods: [...world.goods.values()],
      barriers: [...world.barriers],
      changes: changes.checkpoint(),
    },
    crew: crew.checkpoint(),
    logistics: logistics.checkpoint(),
  }
  const snapshot = structuredClone(data)
  // Task destinations can originate from a resource/plot. Keep coordinates only.
  for (const { task } of [...snapshot.crew.jobs.jobs, ...snapshot.crew.orders]) {
    if (!task) continue
    if ('cell' in task) task.cell = pick(task.cell, 'col', 'row')
    if ('node' in task) task.node = pick(task.node, 'col', 'row')
    if ('plot' in task) task.plot = pick(task.plot, 'col', 'row')
  }
  return snapshot
}

type Description = Pick<SaveInfo, 'slot' | 'name'> & Partial<Pick<SaveInfo, 'id' | 'createdAt' | 'thumbnail'>>
export function snapshot(game: Game, info: Description, view?: ViewState): Draft {
  const state = capture(game),
    { world, clock } = state
  const now = Date.now()
  return {
    gameVersion,
    schemaVersion,
    id: info.id ?? crypto.randomUUID(),
    slot: info.slot,
    name: info.name.trim(),
    createdAt: info.createdAt ?? now,
    modifiedAt: Math.max(info.createdAt ?? 0, now),
    seed: world.seed,
    generatorVersion: world.generatorVersion,
    tick: clock.tick,
    seconds: clock.tick / 20,
    population: game.crew.residents,
    buildings: world.buildings.length,
    thumbnail: info.thumbnail,
    view: view && { ...view },
    state,
  }
}
