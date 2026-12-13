import rules from '../../data/logistics.json'
import { distance, index, type Cell } from '../../world/hex'
import type { WorkerSystem } from '../workers/system'
import type { Job } from '../workers/jobs'
import type { Profession, Worker } from '../workers/model'
import { facing } from '../workers/traffic'
import { Construction } from '../construction/system'
import type { Building, Material } from '../../world/model'
import defs from '../../data/buildings.json'
import { Ledger, supported, Warehouse, type Port } from './inventory'
import { Shipping } from './shipping'
import { Harvest } from './harvest'

export class Logistics {
  readonly construction: Construction
  readonly ports: Warehouse[] = []
  readonly stores: Warehouse[] = []
  readonly ledger: Ledger
  readonly shipping: Shipping
  readonly harvest: Harvest
  private serial = 0
  private readonly stopRemove: () => void
  private readonly stop: () => void
  private readonly stopEdits: () => void
  private readonly cancelIds = new Set<number>()

  constructor(readonly s: WorkerSystem, staff: Partial<Record<Profession, number>> = rules.staff) {
    if (s.logistics) throw new Error('Duplicate logistics system')
    const roster = Object.entries(staff).flatMap(([role, count]) => Array<Profession>(count).fill(role as Profession))
    if (roster.length) s.workers.forEach((w, i) => { w.profession = roster[i % roster.length] })
    this.sync()
    this.ledger = new Ledger(s.changes.world, s.workers, this.ports)
    this.shipping = new Shipping(s, this.ports, this.ledger)
    this.harvest = new Harvest(s, this.ledger)
    this.construction = new Construction(this)
    // An editor removal must not bypass a managed site's refunds.
    this.stopRemove = s.changes.preventRemoval(b => this.construction.sites.has(b.id))
    this.stop = s.changes.subscribe(({ kind }) => {
      if (kind === 'building') this.sync()
      if (kind !== 'goods' && kind !== 'owner' && kind !== 'appearance') this.shipping.invalidate()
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

  open(b: Building, capacity: number, port: Port) {
    const id = this.serial = Math.max(b.id, this.serial + 1)
    const p = new Warehouse(b, capacity, id, port)
    this.ports.push(p)
    if (port === 'warehouse') this.stores.push(p)
    return p
  }

  retire(b: Building) {
    for (const items of [this.ports, this.stores]) {
      for (let i = items.length - 1; i >= 0; i--) {
        const p = items[i]
        if (p.building === b && !p.active) items.splice(i, 1)
      }
    }
  }

  private sync() {
    const buildings = this.s.changes.world.buildings
    for (const p of this.ports) if (!buildings.includes(p.building)) p.active = false
    for (const b of buildings) {
      if (b.stage || this.ports.some(p => p.active && p.building === b)) continue
      const def = defs[b.kind]
      if (def.warehouse) this.open(b, def.warehouse, 'warehouse')
      if (def.production === 'saw') {
        const input = this.open(b, rules.saw.buffer, 'input')
        input.limit[rules.saw.input as Material] = rules.saw.buffer
        this.open(b, rules.saw.buffer, 'output')
      }
    }
  }

  entrance(p: Cell) {
    return this.s.changes.world.buildings.some(b => b.entrances.some(e => distance(e, p) === 0))
  }

  cancel(id: number) { this.cancelIds.add(id) }

  validate() {
    for (const id of this.cancelIds) this.shipping.cancel(id)
    this.cancelIds.clear()
    this.construction.update()
    this.shipping.validate()
    const { changes: { world } } = this.s
    for (const j of this.s.jobs.all.values()) {
      if (j.task.kind !== 'harvest') continue
      const { node, baseId } = j.task
      const base = baseId && this.construction.sites.get(baseId)
      if (world.tiles[index(world, node)].owner !== j.owner ||
        (baseId && (!base || distance(base.building, node) > base.range))) this.s.cancel(j.id)
    }
  }

  dispatch() {
    this.shipping.assignLegs()
    if ((this.s.tick - 1) % rules.dispatchTicks) return
    const free = this.s.workers.filter(w => w.state === 'SeekingJob' && !w.jobId && !this.s.pending(w) && !this.shipping.get(w))
    this.shipping.dispatch(free)
    this.construction.dispatch(free)
    this.harvest.dispatch(free)
  }

  hold(w: Worker) {
    return !!w.cargo || !!this.shipping.get(w) || (w.profession !== 'general' && (this.s.tick - 1) % rules.dispatchTicks !== 0)
  }

  arrive(w: Worker, j: Job) {
    this.construction.arrive(w, j)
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
    if (t.kind === 'grade' || t.kind === 'build' || t.kind === 'saw') return this.construction.work(w, job)
    if (t.kind === 'harvest') return this.harvest.finish(w, job)
    if (t.kind === 'pickup') return this.shipping.pickup(t.shipment, w)
    if (t.kind === 'deliver') return this.shipping.deliver(t.shipment, w)
    return true
  }

  release(job: Job, reason: 'completed' | 'failed' | 'cancelled') {
    const t = job.task
    this.construction.releaseJob(job)
    if (t.kind === 'harvest') this.harvest.release(job, reason)
    if (reason !== 'completed' && (t.kind === 'pickup' || t.kind === 'deliver' || t.kind === 'approach')) this.shipping.release(t.shipment, reason)
  }

  destroy() {
    this.stop()
    this.stopEdits()
    this.stopRemove()
    this.construction.destroy()
    this.shipping.destroy()
    this.ports.length = 0
    this.harvest.destroy()
    this.cancelIds.clear()
    this.stores.length = 0
    this.s.logistics = undefined
  }
}
