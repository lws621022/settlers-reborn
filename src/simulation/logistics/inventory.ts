import rules from '../../data/logistics.json'
import type { Building, Material, World } from '../../world/model'
import type { Worker } from '../workers/model'

export const materials = Object.keys(rules.materials) as Material[]
export const quantities = () => ({ log: 0, stone: 0 })
export const sum = (q: ReturnType<typeof quantities>) => q.log + q.stone
export function supported(kind: string): kind is Material { return Object.hasOwn(rules.materials, kind) }

export class Warehouse {
  readonly stock = quantities()
  readonly accepted = new Set(materials)
  readonly receipts = new Map<number, { kind: Material; amount: number }>()
  active = true
  get id() { return this.building.id }
  get owner() { return this.building.owner }
  get reserved() {
    let n = 0
    for (const r of this.receipts.values()) n += r.amount
    return n
  }
  get available() { return this.capacity - sum(this.stock) - this.reserved }

  constructor(readonly building: Building, public capacity = rules.warehouseCapacity) {
    if (!Number.isSafeInteger(capacity) || capacity < 0) throw new RangeError('Invalid capacity')
  }

  book(id: number, kind: Material, amount: number) {
    if (!this.active || !this.accepted.has(kind) || this.receipts.has(id)
      || !Number.isSafeInteger(amount) || amount <= 0 || amount > this.available) return false
    this.receipts.set(id, { kind, amount })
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
  readonly external = quantities()
  errors = 0
  checks = 0

  constructor(private world: World, private workers: Worker[], private stores: Warehouse[]) {
    for (const k of materials) this.initial[k] = this.balance(k).actual
  }

  balance(k: Material) {
    let ground = 0, carried = 0, stored = 0, reserved = 0
    for (const p of this.world.goods.values()) if (p.kind === k) {
      ground += p.amount
      reserved += p.reserved
    }
    for (const w of this.workers) if (w.cargo?.kind === k) carried += w.cargo.amount
    for (const s of this.stores) stored += s.stock[k]
    const actual = ground + carried + stored
    const expected = this.initial[k] + this.external[k] + this.produced[k] - this.consumed[k]
    return { ground, carried, stored, reserved, actual, expected, difference: actual - expected }
  }

  verify() {
    this.checks++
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
      && materials.every(k => Number.isSafeInteger(store.stock[k]) && store.stock[k] >= 0)
    if (!valid) {
      this.errors++
      throw new Error('Logistics conservation invariant failed')
    }
  }
}
