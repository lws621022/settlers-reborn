import type { Pathfinder } from '../../navigation/pathfinder'
import { distance, index, neighbor, neighbors, type Cell } from '../../world/hex'
import type { Settings, Worker } from './model'

export function facing(from: Cell, to: Cell) {
  for (let d = 0; d < 6; d++) {
    const n = neighbor(from, d)
    if (n.col === to.col && n.row === to.row) return d
  }
  return 2
}

/** Dynamic reservations never write to the static graph. Hold the source until touchdown. */
export class Traffic {
  readonly occupants: Map<number, Worker>
  readonly inbound: Map<number, Worker>
  yieldable=(w:Worker)=>!w.duty
  passes = 0
  yields = 0

  constructor(private readonly finder: Pathfinder, private readonly config: Settings, workers: Worker[], shared?:Traffic) {
    this.occupants=shared?.occupants??new Map()
    this.inbound=shared?.inbound??new Map()
    for (const w of workers) this.occupants.set(this.id(w.cell), w)
  }

  private id(p: Cell) { return index(this.world, p) }
  private get world() { return this.finder.changes.world }
  private movement(w: Worker) { return this.finder.policy(w.profile) }
  free(p: Cell) { return !this.occupants.has(this.id(p)) && !this.inbound.has(this.id(p)) }

  private start(w: Worker, next: Cell, passing = false) {
    w.next = next
    w.wait = 0
    w.direction = facing(w.cell, next)
    w.passing = passing
    this.inbound.set(this.id(next), w)
  }

  private release(w: Worker) {
    if (w.next) this.inbound.delete(this.id(w.next))
    w.next = undefined
    w.passing = false
    w.progress = 0
  }

  abort(w: Worker) {
    const partner = w.passing && w.next && this.occupants.get(this.id(w.next))
    if (partner) this.release(partner)
    this.release(w)
  }

  displace(w: Worker) {
    this.abort(w)
    const dest = neighbors(this.world, w.cell).find(p => this.free(p) && this.movement(w).canStand(p))
    if (!dest) return false
    this.occupants.delete(this.id(w.cell))
    w.cell = dest
    this.occupants.set(this.id(dest), w)
    w.snapshot()
    return true
  }

  /** Resolve conflicting intents in order of time blocked, then job priority and stable ID. */
  request(w: Worker) {
    const dest = w.path[w.cursor + 1]
    const policy = this.movement(w)
    if (!dest || !Number.isFinite(policy.cost(w.cell, dest))) return 'invalid'
    const other = this.occupants.get(this.id(dest))
    if (this.free(dest)) {
      this.start(w, dest)
      return 'started'
    }
    if (w.wait < this.config.yieldTicks) return 'waiting'
    const reverse = other?.path[other.cursor + 1]
    const idle = other && !other.jobId && !other.next && (other.state === 'Idle' || other.state === 'SeekingJob')
    if (other && other.owner===w.owner && (reverse||this.yieldable(other)) && !other.next && ((reverse && this.id(reverse) === this.id(w.cell)) || idle)
        && !this.inbound.has(this.id(dest)) && !this.inbound.has(this.id(w.cell))
        && Number.isFinite(this.movement(other).cost(other.cell, w.cell))) {
      if (idle) {
        other.path = [other.cell, w.cell]
        other.cursor = 0
      }
      other.state = 'Moving'
      this.start(w, dest, true)
      this.start(other, w.cell, true)
      this.passes++
      return 'started'
    }
    // A free common neighbour makes an exact two-edge bypass. Never edit a cached path.
    const bypass = neighbors(this.world, w.cell).find(p => distance(p, dest) === 1
      && this.free(p) && Number.isFinite(policy.cost(w.cell, p)) && Number.isFinite(policy.cost(p, dest)))
    if (bypass && w.detours < 2 && w.wait === this.config.yieldTicks && !w.path.slice(w.cursor + 2).some(p => this.id(p) === this.id(bypass))) {
      w.detours++
      w.path = [w.cell, bypass, ...w.path.slice(w.cursor + 1)]
      w.cursor = 0
      this.start(w, bypass)
      this.yields++
      return 'started'
    }
    return 'waiting'
  }

  private land(w: Worker) {
    w.cell = w.next!
    w.cursor++
    this.occupants.set(this.id(w.cell), w)
    this.release(w)
  }

  /** A head-on pair shares the slower pace and commits both positions atomically. */
  advance(w: Worker, dt: number) {
    if (!w.next) return
    const partner = w.passing ? this.occupants.get(this.id(w.next)) : undefined
    if (partner && partner.id < w.id) return
    const rate = (a: Worker) => a.speed * this.movement(a).minimum / this.movement(a).cost(a.cell, a.next!)
    const speed = Math.min(rate(w), partner ? rate(partner) : Infinity)
    if (!speed) {
      this.abort(w)
      return
    }
    const delta = Math.min(1 - w.progress, dt * speed)
    w.walk += delta
    w.progress += delta
    if (partner) {
      partner.walk += delta
      partner.progress = w.progress
    }
    if (w.progress < 1) return
    this.occupants.delete(this.id(w.cell))
    if (partner) this.occupants.delete(this.id(partner.cell))
    this.land(w)
    if (partner) this.land(partner)
  }
}
