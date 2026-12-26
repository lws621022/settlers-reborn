import { loadMap, pick, ref } from '../../core/records'
import { entries, recipes, type Recipe } from '../economy/recipes'
import rules from '../../data/logistics.json'
import type { Building, Material, World } from '../../world/model'
import type { Worker } from '../workers/model'

export const materials = Object.keys(rules.materials) as Material[]
export type Stock = Record<Material, number>
export const quantities = (values: Partial<Stock> = {}): Stock =>
  Object.fromEntries(materials.map(k => [k, values[k] ?? 0])) as Stock
export const sum = (q: ReturnType<typeof quantities>) => materials.reduce((n, k) => n + q[k], 0)
export function supported(kind: string): kind is Material { return Object.hasOwn(rules.materials, kind) }

export type Port = 'warehouse' | 'site' | 'input' | 'output'

/** An inventory with distinct incoming and outgoing claims, addressed by shipment ID. */
export class Warehouse {
  readonly withdrawals = new Map<number, Material>()
  readonly limit = quantities()
  priority = 0
  paused = false

  free(kind: Material) {
    let n = this.stock[kind]
    for (const k of this.withdrawals.values()) if (kind === k) n--
    return n
  }

  incoming(kind: Material) {
    let n = 0
    for (const r of this.receipts.values()) if (r.kind === kind) n += r.amount
    return n
  }

  needs(k: Material) {
    if (!this.active || this.paused || !this.accepted.has(k) || this.port === 'output') return 0
    if (this.port === 'warehouse') return this.available
    return Math.min(this.available, this.limit[k] - this.stock[k] - this.incoming(k))
  }

  reserveOut(id: number, k: Material) {
    if (!this.active || this.free(k) < 1 || this.withdrawals.has(id)
      || (this.port !== 'output' && this.port !== 'warehouse')) return false
    this.withdrawals.set(id, k)
    return true
  }

  take(id: number, k: Material, transfer: () => void) {
    if (!this.active || this.withdrawals.get(id) !== k || this.stock[k] < 1) return false
    this.withdrawals.delete(id)
    this.stock[k]--
    transfer()
    return true
  }
  readonly stock = quantities()
  readonly accepted = new Set(materials)
  readonly receipts = new Map<number, { kind: Material; amount: number }>()
  active = true
  get owner() { return this.building.owner }
  get reserved() {
    let n = 0
    for (const r of this.receipts.values()) n += r.amount
    return n
  }
  get available() { return this.capacity - sum(this.stock) - this.reserved }

  constructor(readonly building: Building, public capacity = rules.warehouseCapacity, readonly id = building.id,
    readonly port: Port = 'warehouse') {
    if (!Number.isSafeInteger(capacity) || capacity < 0) throw new RangeError('Invalid capacity')
  }

  checkpoint() {
    return { ...pick(this,'id','capacity','stock','active','port','limit','priority','paused'),
      building:this.building.id,accepted:[...this.accepted],receipts:[...this.receipts],withdrawals:[...this.withdrawals] }
  }

  static resume(data:ReturnType<Warehouse['checkpoint']>, buildings:Map<number,Building>) {
    const {id,capacity,port,building,accepted,receipts,withdrawals,...state}=data
    const p=new Warehouse(ref(buildings,building),capacity,id,port)
    Object.assign(p,state)
    loadMap(p.receipts,receipts)
    loadMap(p.withdrawals,withdrawals)
    p.accepted.clear()
    for(const k of accepted) p.accepted.add(k)
    return p
  }

  book(id: number, kind: Material, amount: number) {
    if (!this.active || !this.accepted.has(kind) || this.receipts.has(id)
      || !Number.isSafeInteger(amount) || amount <= 0 || amount > this.needs(kind)) return false
    this.receipts.set(id, { kind, amount })
    return true
  }

  /** Free building has its own source. Preserve space already promised to porters. */
  grant(kind: Material, target: number, world: World) {
    const atlas = world.atlas
    if (!atlas?.mode.free || !atlas.mode.unlimited || this.building !== world.buildings[0]
      || this.port !== 'warehouse' || !this.active || !Number.isSafeInteger(target)) return false
    const qty = Math.min(this.available, target - this.stock[kind])
    if (qty <= 0) return false
    const total = (atlas.grants[kind] ?? 0) + qty
    if (!Number.isSafeInteger(total)) throw Error('自由補給超出可記錄範圍')
    atlas.grants[kind] = total
    this.stock[kind] += qty
    return true
  }

  receive(id: number, kind: Material, amount: number) {
    const receipt = this.receipts.get(id)
    if (!this.active || !this.accepted.has(kind) || !receipt || receipt.kind !== kind || receipt.amount !== amount
      || this.available < 0) return false
    this.receipts.delete(id)
    this.stock[kind] += amount
    return true
  }
}

/** Reconcile independent physical collections. Reservations are subsets, never additional stock. */
export class Ledger {
  readonly initial = quantities()
  readonly produced = quantities()
  readonly extracted = quantities()
  readonly consumed = quantities()
  readonly delivered = quantities()
  readonly processed = quantities()
  readonly ingredients = quantities()
  readonly built = quantities()
  readonly salvaged = quantities()
  readonly external = quantities()
  readonly cycles = new Map<string, { count: number; used: Stock; made: Stock }>()
  readonly regenerated = quantities()
  private readonly sealed = new WeakSet<object>()
  errors = 0
  checks = 0

  constructor(private world: World, private workers: Worker[], private stores: Warehouse[],private owner=1) {
    for (const k of materials) this.initial[k] = this.balance(k).actual
  }

  checkpoint() {
    return { ...pick(this,'initial','produced','extracted','consumed','delivered','processed','ingredients',
      'built','salvaged','external','regenerated'),cycles:[...this.cycles] }
  }

  resume({cycles,...values}:ReturnType<Ledger['checkpoint']>) {
    Object.assign(this,values)
    loadMap(this.cycles,cycles)
  }

  balance(k: Material) {
    let ground = 0, carried = 0, stored = 0, reserved = 0
    for (const p of this.world.goods.values()) if (p.owner===this.owner&&p.kind === k) {
      ground += p.amount
      reserved += p.reserved
    }
    for (const w of this.workers) if (w.cargo?.kind === k) carried += w.cargo.amount
    let site = 0, input = 0, output = 0
    for (const s of this.stores) {
      if (s.port === 'site') site += s.stock[k]
      else if (s.port === 'input') input += s.stock[k]
      else if (s.port === 'output') output += s.stock[k]
      else stored += s.stock[k]
    }
    let equipped = 0
    for (const w of this.workers) if (w.owner===this.owner && (w.tool === k || w.weapon===k)) equipped++
    const actual = ground + carried + stored + site + input + output + equipped
    const expected = this.initial[k] + (this.world.atlas?.grants[k] ?? 0) + this.external[k] + this.produced[k] - this.consumed[k]
      + this.processed[k] + this.salvaged[k] - this.ingredients[k] - this.built[k]
    return { equipped, ground, carried, stored, site, input, output, reserved, actual, expected, difference: actual - expected }
  }

  /** A single-use work ticket commits all ports and both sides of the recipe journal together. */
  convert(ticket: object, r: Recipe, supply: Warehouse, product: Warehouse, extract?:()=>boolean) {
    const inputs = entries(r.inputs), outputs = entries(r.outputs)
    if (recipes[r.id] !== r || this.sealed.has(ticket) || !supply.active || !product.active ||
        supply.port !== 'input' || product.port !== 'output' || supply.building !== product.building ||
        supply.building.kind !== r.building || supply.paused || !outputs.length ||
        !this.stores.includes(supply) || !this.stores.includes(product) ||
        ![...inputs,...outputs].every(([k,n]) => supported(k) && Number.isSafeInteger(n) && n > 0) ||
        inputs.some(([k,n]) => supply.free(k) < n) || product.available < outputs.reduce((a,[,n]) => a+n,0)) return false
    const line = this.cycles.get(r.id) ?? { count: 0, used: quantities(), made: quantities() }
    if((r.condition==='shore'||r.condition==='vein')&&!extract?.())return false
    this.sealed.add(ticket)
    for (const [k,n] of inputs) {
      supply.stock[k] -= n
      line.used[k] += n
      this.ingredients[k] += n
    }
    for (const [k,n] of outputs) {
      product.stock[k] += n
      line.made[k] += n
      this.processed[k] += n
    }
    line.count++
    this.cycles.set(r.id, line)
    this.verify()
    return true
  }

  verify(observe=true) {
    if (observe) this.checks++
    const positive = (n: number) => Number.isSafeInteger(n) && n > 0
    let valid = true
    for (const k of materials) {
      const b = this.balance(k)
      valid &&= b.difference === 0 && this.extracted[k] === this.produced[k]
        && Number.isSafeInteger(b.actual) && b.actual >= 0
    }
    for (const p of this.world.goods.values()) valid &&= positive(p.amount) && p.amount <= p.capacity
      && Number.isSafeInteger(p.reserved) && p.reserved >= 0 && p.reserved <= p.amount
    for (const w of this.workers) if (w.cargo) valid &&= positive(w.cargo.amount)
    for (const store of this.stores) valid &&= store.available >= 0
      && materials.every(k => Number.isSafeInteger(store.stock[k]) && store.stock[k] >= 0 && store.free(k) >= 0)
    const used = quantities(), made = quantities()
    for (const [id, line] of this.cycles) {
      const r = recipes[id]
      valid &&= !!r && positive(line.count)
      for (const k of materials) {
        valid &&= line.used[k] === (r.inputs[k] ?? 0) * line.count && line.made[k] === (r.outputs[k] ?? 0) * line.count
        used[k] += line.used[k]
        made[k] += line.made[k]
      }
    }
    valid &&= materials.every(k => used[k] === this.ingredients[k] && made[k] === this.processed[k])
    if (!valid) {
      if (observe) this.errors++
      throw new Error('Logistics conservation invariant failed')
    }
  }
}
