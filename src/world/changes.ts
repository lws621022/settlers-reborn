import { distance, inBounds, index, neighbors, type Cell } from './hex'
import type { Building, Goods, World } from './model'
import { biome, slopeAt } from './terrain'

export type ChangeKind = 'terrain' | 'resource' | 'goods' | 'building' | 'owner' | 'barrier'
export interface Change {
  kind: ChangeKind
  /** Linear tile indices, including neighbours whose slope may have changed. */
  ids: readonly number[]
  revision: number
}

type Listener = (change: Change) => void

/** One writer per generated world. Mutations are coherent before observers run. */
export class WorldChanges {
  private readonly listeners = new Set<Listener>()
  private readonly footprints = new Map<number, Building>()
  revision = 0

  constructor(readonly world: World) {
    for (const b of world.buildings) for (const cell of b.footprint) this.footprints.set(this.id(cell), b)
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(kind: ChangeKind, ids: number[]) {
    const event = { kind, ids, revision: ++this.revision }
    for (const listener of this.listeners) listener(event)
  }

  private id(p: Cell) {
    if (!inBounds(this.world, p)) throw new RangeError('Invalid cell')
    return index(this.world, p)
  }

  buildingAt(p: Cell) { return this.footprints.get(this.id(p)) }

  setElevation(p: Cell, elevation: number) {
    if (!Number.isFinite(elevation)) throw new RangeError('Invalid elevation')
    const id = this.id(p), t = this.world.tiles[id]
    if (t.elevation === elevation) return
    const terrain = biome(elevation, t.moisture)
    if (terrain === 'water' && (this.footprints.has(id) || this.world.goods.has(id)
      || this.world.resources.has(id) || this.world.barriers.has(id))) {
      throw new Error('Clear occupants before flooding')
    }
    Object.assign(t, { elevation, terrain, height: Math.max(0, elevation) })
    if (terrain === 'water') t.owner = null
    const ids = [id, ...neighbors(this.world, p).map(n => this.id(n))]
    for (const i of ids) this.world.tiles[i].slope = slopeAt(this.world, this.world.tiles[i])
    this.emit('terrain', ids)
  }

  setOwner(p: Cell, owner: number | null) {
    const id = this.id(p), t = this.world.tiles[id]
    if (owner !== null && t.terrain === 'water') throw new Error('Cannot claim water')
    if (owner === t.owner) return
    t.owner = owner
    this.emit('owner', [id])
  }

  private requireFree(id: number) {
    const w = this.world
    if (w.tiles[id].terrain === 'water' || this.footprints.has(id) || w.barriers.has(id)
      || w.resources.has(id) || w.goods.has(id)) throw new Error('Occupied or submerged cell')
  }

  setResource(p: Cell, resource: Goods | null) {
    const id = this.id(p)
    if (resource) {
      if (!Number.isSafeInteger(resource.amount) || resource.amount < 1) throw new RangeError('Invalid amount')
      if (!this.world.resources.has(id)) this.requireFree(id)
      this.world.resources.set(id, { ...resource, id, col: p.col, row: p.row })
    } else if (!this.world.resources.delete(id)) return
    this.emit('resource', [id])
  }

  setGoods(p: Cell, goods: Goods | null) {
    const id = this.id(p)
    if (goods) {
      if (!Number.isSafeInteger(goods.amount) || goods.amount < 1) throw new RangeError('Invalid amount')
      if (!this.world.goods.has(id)) this.requireFree(id)
      this.world.goods.set(id, { ...goods })
    } else if (!this.world.goods.delete(id)) return
    this.emit('goods', [id])
  }

  setBarrier(p: Cell, enabled: boolean) {
    const id = this.id(p)
    if (enabled === this.world.barriers.has(id)) return
    if (enabled) {
      this.requireFree(id)
      this.world.barriers.add(id)
    } else this.world.barriers.delete(id)
    this.emit('barrier', [id])
  }

  clearBarriers() {
    if (!this.world.barriers.size) return
    const ids = [...this.world.barriers]
    this.world.barriers.clear()
    this.emit('barrier', ids)
  }

  addBuilding(b: Building) {
    const ids = b.footprint.map(c => this.id(c))
    if (!ids.includes(this.id(b)) || new Set(ids).size !== ids.length
        || this.world.buildings.some(other => other.id === b.id)
        || !b.entrances.length || b.entrances.some(p => ids.includes(this.id(p))
          || !b.footprint.some(c => distance(c, p) === 1))) throw new Error('Invalid building')
    for (const id of ids) this.requireFree(id)
    const copy = structuredClone(b)
    this.world.buildings.push(copy)
    for (const id of ids) this.footprints.set(id, copy)
    this.emit('building', ids)
  }

  removeBuilding(buildingId: number) {
    const slot = this.world.buildings.findIndex(b => b.id === buildingId)
    if (slot < 0) return
    const [b] = this.world.buildings.splice(slot, 1)
    const ids = b.footprint.map(p => this.id(p))
    for (const id of ids) this.footprints.delete(id)
    this.emit('building', ids)
  }
}
