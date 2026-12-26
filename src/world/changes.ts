import type {BrushCell} from './editor'
import {tile} from './atlas'
import { distance, inBounds, index, neighbors, type Cell } from './hex'
import type { Building, Field, Goods, Material, Pile, ResourceKind, Stage, World } from './model'
import rules from '../data/logistics.json'
import { biome, slopeAt } from './terrain'

export type ChangeKind = 'terrain' | 'resource' | 'goods' | 'building' | 'owner' | 'barrier' | 'appearance'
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
  private readonly plots = new Map<number, Field>()
  get fields(): ReadonlyMap<number, Field> { return this.plots }

  setField(p: Cell, next?: Field) {
    const id = this.id(p)
    if (next) {
      if (!this.plots.has(id)) this.requireFree(id)
      if (this.id(next) !== id) throw Error('Invalid field')
      this.plots.set(id, { ...next })
    } else this.plots.delete(id)
    this.emit('appearance',[id])
  }

  revision = 0
  private pileId = 0
  private readonly managed = new Set<(building: Building) => boolean>()
  private readonly edits = new Set<(old?: Pile, next?: Pile) => void>()

  constructor(readonly world: World) {
    world.fields = this.plots
    for (const p of world.goods.values()) this.pileId = Math.max(this.pileId, p.id)
    for (const b of world.buildings) for (const cell of b.footprint) this.footprints.set(this.id(cell), b)
  }

  checkpoint() { return { revision:this.revision, pileId:this.pileId, fields:[...this.plots.values()] } }

  resume({revision,pileId,fields}:ReturnType<WorldChanges['checkpoint']>) {
    if (pileId < this.pileId) throw Error('物資流水號異常')
    this.pileId=pileId
    this.revision=revision
    for (const f of fields) this.plots.set(this.id(f),f)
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

  /** One coherent brush update, including the ring whose edge costs depend on slope. */
  editDraft(patches: ReadonlyMap<number, BrushCell>, starts?: Cell[]) {
    const {world:w}=this, a=w.atlas
    if(!a||w.buildings.length||w.goods.size)throw Error('只能編輯獨立地圖')
    const dirty=new Set<number>()
    if(starts){
      for(const c of [...a.starts,...starts])dirty.add(this.id(c))
      a.starts=starts.map(({col,row})=>({col,row}))
      a.settings.players=starts.length
    }
    let deposits=a.sites.some(s=>patches.has(s.id))
    let decor=a.landmarks.some(i=>patches.has(i))
    for(const [id,p] of patches){
      const t=w.tiles[id]
      a.cover[id]=p.cover
      Object.assign(t, tile(id,w.width,p.cover,p.elevation,p.moisture,p.owned))
      if(p.resource)w.resources.set(id,{...p.resource})
      else w.resources.delete(id)
      deposits ||= !!p.site
      decor ||= p.landmark
      dirty.add(id)
      for(const c of neighbors(w,t))dirty.add(this.id(c))
    }
    if(deposits){
      const rest=a.sites.filter(s=>!patches.has(s.id))
      for(const p of patches.values())if(p.site)rest.push({...p.site})
      a.sites=rest.sort((a,b)=>a.id-b.id)
    }
    if(decor){
      const rest=a.landmarks.filter(id=>!patches.has(id))
      for(const [id,p] of patches)if(p.landmark)rest.push(id)
      a.landmarks=rest.sort((a,b)=>a-b)
    }
    for(const i of dirty)w.tiles[i].slope=slopeAt(w,w.tiles[i])
    if(dirty.size)this.emit('terrain',[...dirty])
  }

  setElevation(p: Cell, elevation: number) {
    if (!Number.isFinite(elevation)) throw new RangeError('Invalid elevation')
    const id = this.id(p), t = this.world.tiles[id]
    if (t.elevation === elevation) return
    const terrain = this.world.atlas && elevation > 0 && t.terrain !== 'water' ? t.terrain : biome(elevation, t.moisture)
    if (terrain === 'water' && (this.plots.has(id) || this.footprints.has(id) || this.world.goods.has(id)
      || this.world.resources.has(id) || this.world.barriers.has(id))) {
      throw new Error('Clear occupants before flooding')
    }
    if (this.world.atlas && terrain !== t.terrain)
      this.world.atlas.cover[id] = terrain === 'water' ? 'shallow' : terrain
    Object.assign(t, { elevation, terrain, height: Math.max(0, elevation) })
    if (terrain === 'water') t.owner = null
    const ids = [id, ...neighbors(this.world, p).map(n => this.id(n))]
    for (const i of ids) this.world.tiles[i].slope = slopeAt(this.world, this.world.tiles[i])
    this.emit('terrain', ids)
  }

  claim(delta: ReadonlyMap<number,number|null>, actor=1) {
    for (const [id,next] of delta) {
      const t=this.world.tiles[id]
      if(!t || t.terrain==='water' || (next!==null && (t.owner!==null || !Number.isSafeInteger(next) || next<1||next>8)) ||
        (next===null && t.owner!==actor)) throw Error('無效領土變更')
    }
    for(const [id,owner] of delta)this.world.tiles[id].owner=owner
    if(delta.size)this.emit('owner',[...delta.keys()])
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
    if (this.plots.has(id) || w.tiles[id].terrain === 'water' || this.footprints.has(id) || w.barriers.has(id)
      || w.resources.has(id) || w.goods.has(id)) throw new Error('Occupied or submerged cell')
  }

  grow(p: Cell, growth: 'seedling' | 'young' | 'mature', amount: number) {
    const id = this.id(p), old = this.world.resources.get(id)
    if (growth === 'seedling') this.requireFree(id)
    else if (!old || old.growth !== (growth === 'young' ? 'seedling' : 'young')) return false
    if (!Number.isSafeInteger(amount) || amount < 1) throw Error('Invalid timber')
    this.world.resources.set(id, { id, col:p.col, row:p.row, kind:'tree', amount:growth === 'mature' ? amount : 0,
      growth:growth === 'mature' ? undefined : growth })
    this.emit(growth === 'young' ? 'appearance' : 'resource', [id])
    return true
  }

  setResource(p: Cell, resource: { kind: ResourceKind; amount: number } | null) {
    const id = this.id(p)
    if (resource) {
      if (!Number.isSafeInteger(resource.amount) || resource.amount < 1) throw new RangeError('Invalid amount')
      if (!this.world.resources.has(id)) this.requireFree(id)
      this.world.resources.set(id, { ...resource, id, col: p.col, row: p.row })
    } else if (!this.world.resources.delete(id)) return
    this.emit('resource', [id])
  }

  onGoodsEdit(notify: (old?: Pile, next?: Pile) => void) {
    this.edits.add(notify)
    return () => this.edits.delete(notify)
  }

  /** Explicit scenario/editor input and withdrawal. Internal transfers use the transactions below. */
  setGoods(p: Cell, goods: (Goods & { owner?: number; capacity?: number }) | null) {
    const id = this.id(p)
    const existing = this.world.goods.get(id)
    const old = existing && { ...existing }
    if (goods) {
      const owner = goods.owner ?? old?.owner ?? 1
      const capacity = old?.capacity ?? goods.capacity ?? rules.pileLimit
      if (!Number.isSafeInteger(capacity) || !Number.isSafeInteger(goods.amount) || goods.amount < 1
        || goods.amount > capacity || goods.amount < (old?.reserved ?? 0)) throw new RangeError('Invalid amount')
      if (!old) this.requireFree(id)
      if (old && (old.kind !== goods.kind || old.owner !== owner)) throw new Error('Different pile')
      if (existing) existing.amount = goods.amount
      else this.world.goods.set(id, { col: p.col, row: p.row, kind: goods.kind, amount: goods.amount, owner,
        capacity, id: ++this.pileId, reserved: 0 })
    } else if (!this.world.goods.delete(id)) return
    for (const edit of this.edits) edit(old, this.world.goods.get(id))
    this.emit('goods', [id])
  }

  canStore(p: Cell, kind: Material, owner: number, amount: number) {
    const id = this.id(p), existing = this.world.goods.get(id)
    if (!Number.isSafeInteger(amount) || amount <= 0) return false
    if (existing) return existing.kind === kind && existing.owner === owner && existing.amount + amount <= existing.capacity
    return amount <= rules.pileLimit && this.world.tiles[id].terrain !== 'water'
      && !this.plots.has(id) && !this.world.barriers.has(id) && !this.footprints.has(id) && !this.world.resources.has(id)
  }

  /** Validate both sides before changing either. Subscribers see the entire exchange. */
  harvest(source: Cell, drop: Cell, kind: Material, owner: number, record: (amount: number) => void) {
    const spec = rules.materials[kind], from = this.id(source), to = this.id(drop)
    const node = this.world.resources.get(from), amount = spec.yield
    if (!node || node.kind !== spec.source || node.amount < amount || this.world.tiles[from].owner !== owner
      || distance(source, drop) > 2 || !this.canStore(drop, kind, owner, amount)) return false
    const pile = this.world.goods.get(to) ?? { id: ++this.pileId, col: drop.col, row: drop.row,
      owner, kind, amount: 0, reserved: 0, capacity: rules.pileLimit }
    node.amount -= amount
    pile.amount += amount
    this.world.goods.set(to, pile)
    if (!node.amount) this.world.resources.delete(from)
    record(amount)
    if (!node.amount) this.emit('resource', [from])
    this.emit('goods', [to])
    return true
  }

  reserve(pile: Pile, delta: number) {
    const id = this.id(pile)
    if (this.world.goods.get(id) !== pile || !Number.isSafeInteger(delta)
        || pile.reserved + delta < 0 || pile.reserved + delta > pile.amount) return false
    pile.reserved += delta
    return true
  }

  take(pile: Pile, amount: number, transfer: () => void) {
    if (!Number.isSafeInteger(amount) || amount < 1 || !this.reserve(pile, -amount)) return false
    const id = this.id(pile)
    pile.amount -= amount
    if (!pile.amount) this.world.goods.delete(id)
    transfer()
    this.emit('goods', [id])
    return true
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

  /** Visual construction stages never alter route costs. Activation changes service capabilities. */
  stage(b: Building, stage: Stage | undefined, supplies: Material[] = []) {
    if (!this.world.buildings.includes(b)) throw Error('Missing building')
    b.stage = stage
    b.supplies = supplies
    this.emit(stage ? 'appearance' : 'building', b.footprint.map(p => this.id(p)))
  }

  /** One preflight, one settlement. The entire refund is visible to the first subscriber. */
  refund(drops: { cell: Cell; amount: number; kind: Material }[], owner: number, settle: () => void) {
    const ids = drops.map(d => this.id(d.cell))
    if (new Set(ids).size !== ids.length || drops.some(d => !this.canStore(d.cell, d.kind, owner, d.amount))) return false
    drops.forEach(({ cell, kind, amount }, i) => {
      const p = this.world.goods.get(ids[i]) ?? { id: ++this.pileId, col: cell.col, row: cell.row,
        owner, kind, amount: 0, reserved: 0, capacity: rules.pileLimit }
      p.amount += amount
      this.world.goods.set(ids[i], p)
    })
    settle()
    if (ids.length) this.emit('goods', ids)
    return true
  }

  preventRemoval(guard: (building: Building) => boolean) {
    this.managed.add(guard)
    return () => this.managed.delete(guard)
  }

  removeBuilding(buildingId: number) {
    const slot = this.world.buildings.findIndex(b => b.id === buildingId)
    if (slot < 0) return
    for (const guard of this.managed) if (guard(this.world.buildings[slot])) throw Error('Use construction removal to refund materials')
    const [b] = this.world.buildings.splice(slot, 1)
    const ids = b.footprint.map(p => this.id(p))
    for (const id of ids) this.footprints.delete(id)
    this.emit('building', ids)
  }
}
