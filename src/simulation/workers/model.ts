import { random } from '../../core/random'
import defaults from '../../data/workers.json'
import type { MovementPolicy } from '../../navigation/policy'
import { index, neighbors, type Cell } from '../../world/hex'
import type { Cargo, Material } from '../../world/model'

export type Settings = typeof defaults
export type State = 'Idle' | 'SeekingJob' | 'WaitingPath' | 'Moving' | 'Working'
  | 'Blocked' | 'Returning' | 'Recovering'
export type Profession = keyof typeof import('../../data/economy.json').roles

export interface Pose {
  cell: Cell
  next?: Cell
  progress: number
  passing: boolean
}

export class Worker implements Pose {
  state: State = 'Idle'
  profession: Profession = 'general'
  tool: Material | null = null
  cargo: Cargo | null = null
  get profile() { return this.cargo ? 'carrier' as const : 'walker' as const }
  jobId?: number
  requestId?: number
  target?: Cell
  path: readonly Cell[] = []
  cursor = 0
  direction = 2
  progress = 0
  next?: Cell
  passing = false
  previous: Pose
  wait = 0
  stuck = 0
  delay = 0
  lastJob = 0
  trips = 0
  detours = 0
  walk = 0
  cell: Cell

  constructor(readonly id: number, readonly owner: number, readonly home: Cell, readonly speed: number) {
    this.cell = home
    this.previous = { cell: home, progress: 0, passing: false }
  }

  snapshot() {
    const p = this.previous
    p.cell = this.cell
    p.next = this.next
    p.progress = this.progress
    p.passing = this.passing
  }
}

/** Sample without replacement from the nearest connected cells, leaving room for traffic. */
export function spawn(policy: MovementPolicy, config: Settings): Worker[] {
  const { world } = policy.changes
  const hall = world.buildings[0]
  if (!hall || !config.count) return []
  const cells = policy.goals({ buildingId: hall.id })
  if (!cells.length) return []
  const seen = new Set(cells.map(p => index(world, p)))
  const limit = config.count * config.spawnCellsPerWorker + cells.length
  for (let i = 0; i < cells.length && cells.length < limit; i++) {
    for (const p of neighbors(world, cells[i])) {
      const id = index(world, p)
      if (seen.has(id) || !Number.isFinite(policy.cost(cells[i], p))) continue
      seen.add(id)
      cells.push(p)
    }
  }
  if (cells.length >= config.count + hall.entrances.length) cells.splice(0, hall.entrances.length)
  const workers: Worker[] = []
  const stagger = Math.max(config.spawnStaggerTicks, Math.ceil(config.count / config.pathBudget))
  for (let i = 0; i < Math.min(config.count, cells.length); i++) {
    const pick = i + Math.floor(random(world.seed, i, 103) * (cells.length - i))
    const w = new Worker(i + 1, hall.owner, cells[pick], config.speed)
    cells[pick] = cells[i]
    w.delay = 1 + i % stagger
    workers.push(w)
  }
  return workers
}
