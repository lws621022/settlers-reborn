import { profiles } from '../data/navigation.json'
import { distance, inBounds, index, neighbors, type Cell } from '../world/hex'
import type { WorldChanges } from '../world/changes'

export type Profile = keyof typeof profiles
export type Destination = Cell | { resource: Cell } | { buildingId: number }

/** Entry costs are positive integer points. Zero in the JSON means impassable. */
export class MovementPolicy {
  readonly rules
  readonly minimum: number

  constructor(readonly changes: WorldChanges, readonly profile: Profile = 'walker') {
    this.rules = profiles[profile]
    this.minimum = Math.min(...Object.values(this.rules.terrain).filter(n => n > 0))
  }

  canStand(p: Cell): boolean {
    const w = this.changes.world
    if (!inBounds(w, p)) return false
    const id = index(w, p), t = w.tiles[id]
    return this.rules.terrain[t.terrain] > 0 && t.slope <= this.rules.maxSlopeDegrees
      && !w.resources.has(id) && !w.barriers.has(id) && !this.changes.buildingAt(p)
  }

  cost(from: Cell, to: Cell) {
    if (!this.canStand(from) || !this.canStand(to) || distance(from, to) !== 1) return Infinity
    const w = this.changes.world, t = w.tiles[index(w, to)]
    const dh = t.height - w.tiles[index(w, from)].height
    if (Math.abs(dh) > this.rules.maxStepMetres) return Infinity
    const rate = dh > 0 ? this.rules.uphillPerMetre : this.rules.downhillPerMetre
    return this.rules.terrain[t.terrain] + Math.round(Math.abs(dh) * rate)
  }

  /** A blocked destination is never silently replaced by a nearby tile. */
  goals(target: Destination): Cell[] {
    const w = this.changes.world
    if ('resource' in target) {
      const p = target.resource
      if (!inBounds(w, p) || !w.resources.has(index(w, p))) return []
      return neighbors(w, p).filter(n => this.canStand(n))
    }
    if ('buildingId' in target) {
      const building = w.buildings.find(b => b.id === target.buildingId)
      return building?.entrances.filter(p => this.canStand(p)) ?? []
    }
    return this.canStand(target) ? [target] : []
  }
}
