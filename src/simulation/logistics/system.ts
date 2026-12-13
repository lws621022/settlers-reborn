import rules from '../../data/logistics.json'
import { distance, index, type Cell } from '../../world/hex'
import type { WorkerSystem } from '../workers/system'
import type { Job } from '../workers/jobs'
import type { Profession, Worker } from '../workers/model'
import { facing } from '../workers/traffic'
import { Ledger, supported, Warehouse } from './inventory'
import { Shipping } from './shipping'
import { Harvest } from './harvest'

export class Logistics {
  readonly stores: Warehouse[] = []
  readonly ledger: Ledger
  readonly shipping: Shipping
  readonly harvest: Harvest
  private readonly stop: () => void
  private readonly stopEdits: () => void
  private readonly cancelIds = new Set<number>()

  constructor(readonly s: WorkerSystem, staff: Partial<Record<Profession, number>> = rules.staff) {
    if (s.logistics) throw new Error('Duplicate logistics system')
    const roster = Object.entries(staff).flatMap(([role, count]) => Array<Profession>(count).fill(role as Profession))
    if (roster.length) s.workers.forEach((w, i) => { w.profession = roster[i % roster.length] })
    this.sync()
    this.ledger = new Ledger(s.changes.world, s.workers, this.stores)
    this.shipping = new Shipping(s, this.stores, this.ledger)
    this.harvest = new Harvest(s, this.ledger)
    this.stop = s.changes.subscribe(({ kind }) => {
      if (kind === 'building') this.sync()
      if (kind !== 'goods' && kind !== 'owner') this.shipping.invalidate()
    })
    this.stopEdits = s.changes.onGoodsEdit((old, next) => {
      // Explicit editor events only. Game production always goes through harvest.
      const kind = old?.kind ?? next?.kind
      if (!kind || !supported(kind)) return
      const delta = (next?.amount ?? 0) - (old?.amount ?? 0)
      if (delta > 0) this.ledger.external[kind] += delta
      else this.ledger.consumed[kind] -= delta
      this.ledger.verify()
    })
    s.logistics = this
  }

  private sync() {
    const buildings = this.s.changes.world.buildings
    for (const store of this.stores) store.active = buildings.includes(store.building)
    for (const b of buildings) if (!this.stores.some(store => store.building === b)) {
      let id = b.id
      while (this.stores.some(store => store.id === id)) id++
      this.stores.push(new Warehouse(b, rules.warehouseCapacity, id))
    }
  }

  entrance(p: Cell) {
    return this.s.changes.world.buildings.some(b => b.entrances.some(e => distance(e, p) === 0))
  }

  cancel(id: number) { this.cancelIds.add(id) }

  validate() {
    for (const id of this.cancelIds) this.shipping.cancel(id)
    this.cancelIds.clear()
    this.shipping.validate()
    const { changes: { world } } = this.s
    for (const j of this.s.jobs.all.values()) {
      if (j.task.kind === 'harvest' && world.tiles[index(world, j.task.node)].owner !== j.owner) this.s.cancel(j.id)
    }
  }

  dispatch() {
    this.shipping.assignLegs()
    if ((this.s.tick - 1) % rules.dispatchTicks) return
    const free = this.s.workers.filter(w => w.state === 'SeekingJob' && !w.jobId && !this.s.pending(w) && !this.shipping.get(w))
    this.shipping.dispatch(free)
    this.harvest.dispatch(free)
  }

  hold(w: Worker) {
    return !!w.cargo || !!this.shipping.get(w) || (w.profession !== 'general' && (this.s.tick - 1) % rules.dispatchTicks !== 0)
  }

  arrive(w: Worker, j: Job) {
    const t = j.task
    if (t.kind === 'harvest') {
      w.delay = rules.materials[t.material].workTicks
      w.direction = facing(w.cell, t.node)
    }
    if (t.kind === 'approach') w.delay = 1
    if (t.kind === 'pickup') w.delay = rules.pickupTicks
    if (t.kind === 'deliver') w.delay = rules.unloadTicks
  }

  finish(w: Worker, job: Job) {
    const t = job.task
    if (t.kind === 'harvest') return this.harvest.finish(w, job)
    if (t.kind === 'pickup') return this.shipping.pickup(t.shipment, w)
    if (t.kind === 'deliver') return this.shipping.deliver(t.shipment, w)
    return true
  }

  release(job: Job, reason: 'completed' | 'failed' | 'cancelled') {
    const t = job.task
    if (t.kind === 'harvest') this.harvest.release(job, reason)
    if (reason !== 'completed' && (t.kind === 'pickup' || t.kind === 'deliver' || t.kind === 'approach')) this.shipping.release(t.shipment, reason)
  }

  destroy() {
    this.stop()
    this.stopEdits()
    this.shipping.destroy()
    this.harvest.destroy()
    this.cancelIds.clear()
    this.stores.length = 0
    this.s.logistics = undefined
  }
}
