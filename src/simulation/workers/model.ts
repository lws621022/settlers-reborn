import {residentOffset} from '../skirmish/identity'
import { random } from '../../core/random'
import defaults from '../../data/workers.json'
import type { MovementPolicy } from '../../navigation/policy'
import crowd from '../../data/territory.json'
import { distance, index, neighbors, type Cell } from '../../world/hex'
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
  duty = false
  weapon?: 'sword' | 'bow'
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

  constructor(readonly id: number, readonly owner: number, readonly home: Cell, public speed: number) {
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
export function spawn(policy: MovementPolicy, config: Settings, spread=false, owner=1): Worker[] {
  const { world } = policy.changes
  const hall = world.buildings.find(b=>b.owner===owner&&b.kind==='hall')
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
  // Leave work space for the first workshops. Do not discard cells on small islands.
  if (spread && config.count >= crowd.crowd) {
    const sorted = cells.map((p,i)=>({p,score:distance(hall,p),tie:random(world.seed,i,357)}))
      .sort((a,b)=>a.score-b.score||a.tie-b.tie)
    const near=sorted.filter(v=>v.score>=crowd.keepOpen&&v.score<=11).slice(0,Math.min(62,Math.floor(config.count/3)))
    const first=new Set(near)
    // Prefer the outer ring, but retain vacancies even on islands close to saturation.
    const rank=(v:typeof sorted[number])=>v.score<crowd.keepOpen?2:v.score>12&&v.tie>=crowd.outerReserve?0:1
    const tie=(p:Cell)=>random(world.seed,index(world,p),448)
    const rest=sorted.filter(v=>!first.has(v)).sort((a,b)=>rank(a)-rank(b)||tie(a.p)-tie(b.p))
    cells.splice(0,cells.length,...near.concat(rest).map(v=>v.p))
  }
  const stagger = Math.max(config.spawnStaggerTicks, Math.ceil(config.count / config.pathBudget))
  for (let i = 0; i < Math.min(config.count, cells.length); i++) {
    const pick = spread && config.count >= crowd.crowd ? i : i + Math.floor(random(world.seed, i, 103) * (cells.length - i))
    const w = new Worker(residentOffset(owner) + i + 1, hall.owner, cells[pick], config.speed)
    cells[pick] = cells[i]
    w.delay = 1 + i % stagger
    workers.push(w)
  }
  return workers
}
