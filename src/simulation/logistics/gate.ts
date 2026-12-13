import { distance, index, neighbors, type Cell } from '../../world/hex'
import type { WorkerSystem } from '../workers/system'
import type { Shipment } from './shipping'

/** A short, connected approach to each door. Destinations stay traversable during queuing. */
export class Gate {
  private spaces = new Map<number, Cell[]>()
  constructor(private s: WorkerSystem) {}
  reset() { this.spaces.clear() }

  private around(door: Cell) {
    const { changes: { world }, finder } = this.s
    const key = index(world, door)
    const known = this.spaces.get(key)
    if (known) return known
    const policy = finder.policy('carrier')
    const seen = new Set([key])
    const queue = [door], spots: Cell[] = []
    for (const p of queue) {
      for (const q of neighbors(world, p)) {
        const i = index(world, q)
        if (seen.has(i) || !Number.isFinite(policy.cost(q, p))) continue
        seen.add(i)
        if (distance(q, door) < 3) queue.push(q)
        if (!this.s.logistics?.entrance(q) && neighbors(world, q).filter(n => Number.isFinite(policy.cost(q, n))).length > 2) spots.push(q)
      }
    }
    this.spaces.set(key, spots)
    return spots
  }

  /** Returning the door is the only way to take the actual service lock. */
  target(t: Shipment, door: Cell) {
    const { tick, jobs, changes: { world }, traffic, finder } = this.s
    const w = t.worker
    const free = (p: Cell) => !jobs.spots.has(index(world, p))
    const nearby = distance(w.cell, door) <= 1 && (distance(w.cell, door) === 0 ||
      Number.isFinite(finder.policy('carrier').cost(w.cell, door)))
    if (nearby) {
      t.near ??= tick
      if (free(door)) return door
      return
    }
    const spaces = this.around(door)
    const d = distance(w.cell, door)
    // Allow promotion even if stationary neighbours are temporarily occupied.
    if (d <= 2 && spaces.some(p => !distance(w.cell, p))) {
      t.near ??= tick
      if (free(door)) return door
      return
    }
    const ranked = spaces.filter(p => free(p) && traffic.free(p) && distance(p, door) < d
      && !world.goods.has(index(world, p)))
    const cost = (p: Cell) => 2 * distance(door, p) + distance(w.cell, p)
    const spot = ranked.sort((a, b) => cost(a) - cost(b))[0]
    if (spot) return spot
    // A one-tile canyon has no safe waiting bay. Allow the oldest to traverse it.
    if (!spaces.length && free(door)) return door
    // Never reserve an entrance remotely just because its queue is busy.
    // When all nearby cells are blocked by stationary units the traffic system can swap.
    const fallback = spaces.find(p => !jobs.spots.has(index(world, p)) && distance(p, door) < d)
    if (tick - (t.stalled ??= tick) >= 40) return fallback ?? (free(door) ? door : undefined)
  }
}
