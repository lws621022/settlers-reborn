import rules from '../../data/logistics.json'
import { distance, index, type Cell } from '../../world/hex'
import type { Material, Pile } from '../../world/model'
import type { WorkerSystem } from '../workers/system'
import type { Worker } from '../workers/model'
import { supported, type Ledger, type Warehouse } from './inventory'

type Phase = 'checking' | 'pickup' | 'carrying' | 'deliver' | 'completed' | 'cancelled' | 'failed'
/** One waiting bid per available pile. No worker or stock has been reserved yet. */
export interface Demand {
  id: number
  phase: 'waiting'
  owner: number
  source: Pile
  kind: Material
  amount: number
  priority: number
  created: number
}
export interface Shipment {
  id: number
  owner: number
  kind: Material
  amount: number
  worker: Worker
  source?: Pile
  store: Warehouse
  entrance: Cell
  priority: number
  phase: Phase
  reason?: string
  probe?: number
  sourceReserved: boolean
  capacityReserved: boolean
  picked?: number
  job?: number
  version: number
}

export class Shipping {
  private serial = 0
  private readonly retry = new Map<number, number>()
  readonly pending = new Map<number, Demand>()
  private readonly lastStore = new Map<number, Warehouse>()
  private readonly rejected = new Map<number, Warehouse>()
  private readonly assigned = new Map<Worker, Shipment>()
  private readonly origins = new Map<Worker, Pile>()
  readonly active = new Map<number, Shipment>()
  readonly history: Shipment[] = []
  readonly priorities = { log: rules.materials.log.priority, stone: rules.materials.stone.priority }
  completed = 0
  failed = 0
  cancelled = 0
  gateTicks = 0
  gateMax = 0
  admissions = 0
  version = 0

  constructor(private s: WorkerSystem, private stores: Warehouse[], private ledger: Ledger) {}

  get(w: Worker) { return this.assigned.get(w) }

  private current(p: Pile) {
    const { world } = this.s.changes
    return world.goods.get(index(world, p))?.id === p.id
  }

  private close(t: Shipment, phase: 'completed' | 'cancelled' | 'failed', reason: string) {
    if (!this.active.delete(t.id)) return
    this.assigned.delete(t.worker)
    this[phase]++
    if (t.probe) this.s.routes.cancelProbe(t.probe)
    if (t.sourceReserved && t.source && this.current(t.source)) this.s.changes.reserve(t.source, -t.amount)
    t.store.receipts.delete(t.id)
    t.capacityReserved = t.sourceReserved = false
    t.phase = phase
    t.reason = reason
    if (phase !== 'completed') {
      this.lastStore.set(t.worker.id, t.store)
      if (t.source) {
        this.retry.set(t.source.id, this.s.tick + rules.retryTicks)
        this.rejected.set(t.source.id, t.store)
      }
      if (t.worker.cargo) t.worker.delay = rules.retryTicks
    } else {
      this.origins.delete(t.worker)
      this.lastStore.delete(t.worker.id)
    }
    this.history.push(t)
    if (this.history.length > 80) this.history.shift()
    this.ledger.verify()
  }

  cancel(id: number, reason = '取消指令', failed = false) {
    const t = this.active.get(id)
    if (!t) return
    this.close(t, failed ? 'failed' : 'cancelled', reason)
    if (t.job) this.s.cancel(t.job)
  }

  release(id: number, reason: 'failed' | 'cancelled') {
    const t = this.active.get(id)
    if (t) this.close(t, reason, reason === 'failed' ? '無路或重試用盡' : '取消或工作格失效')
  }

  validate() {
    for (const t of this.active.values()) {
      if (!t.store.active || !t.store.accepted.has(t.kind) || !t.store.receipts.has(t.id)
        || !this.s.finder.policy('carrier').canStand(t.entrance)) this.cancel(t.id, '倉庫或入口失效', true)
      else if (t.sourceReserved && (!t.source || !this.current(t.source))) this.cancel(t.id, '來源已消失', true)
    }
  }

  private start(w: Worker, kind: Material, amount: number, source?: Pile) {
    const { tick, changes, routes, finder } = this.s
    const carrier = finder.policy('carrier')
    const from = source ?? w.cell
    if (!carrier.canStand(from)) return false
    const previous = source ? this.rejected.get(source.id) : this.lastStore.get(w.id)
    const options = this.stores.filter(b => b.active && b.owner === w.owner && b.available >= amount && b.accepted.has(kind))
      .sort((a, b) => Number(a === previous) - Number(b === previous)
        || distance(from, a.building) - distance(from, b.building))
    for (const store of options) {
      const entrance = store.building.entrances.find(e => carrier.canStand(e))
      if (!entrance) continue
      const id = (source && this.pending.get(source.id)?.id) ?? ++this.serial
      if (!store.book(id, kind, amount)) continue
      if (source && !changes.reserve(source, amount)) { store.receipts.delete(id); return false }
      const t: Shipment = { id, worker: w, owner: w.owner, kind, amount, source: source ?? this.origins.get(w),
        store, entrance, sourceReserved: !!source, capacityReserved: true, phase: 'checking',
        version: this.version, priority: this.priorities[kind] }
      this.active.set(id, t)
      this.assigned.set(w, t)
      t.probe = routes.probe({ start: from, target: entrance, profile: 'carrier' }, tick, result => {
        if (!this.active.has(id)) return
        t.probe = undefined
        if (!result.path) { this.cancel(id, '無載重路線', true); return }
        t.version = this.version
        t.phase = source ? 'pickup' : 'carrying'
        if (!source) t.picked = this.s.tick
      })
      this.ledger.verify()
      return true
    }
    return false
  }

  /** Only one inbound job per work cell. Age grows without bound relative to the adjustable priority. */
  dispatch(free: Worker[]) {
    const { changes: { world }, tick, jobs } = this.s
    const porters = free.filter(w => w.profession === 'porter' && !this.assigned.has(w))
    for (const w of porters) if (w.cargo) this.start(w, w.cargo.kind, w.cargo.amount)
    if (!porters.some(w => !w.cargo) || !this.stores.some(b => b.active && b.available > 0)) return
    for (const [id, bid] of this.pending) if (!this.current(bid.source)) this.pending.delete(id)
    const waiting: Demand[] = []
    for (const [cell, pile] of world.goods) {
      if (!supported(pile.kind) || pile.amount <= pile.reserved || tick < (this.retry.get(pile.id) ?? 0)
        || jobs.spots.has(cell)) continue
      const bid: Demand = this.pending.get(pile.id) ?? {
        id: ++this.serial, phase: 'waiting', source: pile, kind: pile.kind, amount: 1,
        owner: pile.owner, created: tick, priority: this.priorities[pile.kind],
      }
      bid.priority = this.priorities[bid.kind]
      this.pending.set(pile.id, bid)
      waiting.push(bid)
    }
    const score = (bid: Demand) => bid.priority + (tick - bid.created) / rules.priorityAgeTicks
    waiting.sort((a, b) => score(b) - score(a) || a.source.id - b.source.id)
    for (const { source: pile, kind, amount } of waiting) {
      const w = porters.filter(p => !p.cargo && !this.assigned.has(p) && p.owner === pile.owner)
        .sort((a, b) => distance(a.cell, pile) - distance(b.cell, pile) || a.lastJob - b.lastJob)[0]
      if (w && this.start(w, kind, amount, pile)) {
        this.pending.delete(pile.id)
        this.rejected.delete(pile.id)
        this.retry.delete(pile.id)
      }
    }
  }

  assignLegs() {
    const { jobs, tick, changes: { world } } = this.s
    for (const t of this.active.values()) {
      const w = t.worker
      if (w.jobId || w.state !== 'SeekingJob' || t.probe) continue
      const pickup = t.phase === 'pickup'
      if (!pickup && t.phase !== 'carrying') continue
      const cell = pickup ? t.source! : t.entrance
      if (jobs.spots.has(index(world, cell))) continue
      const job = jobs.add({ kind: pickup ? 'pickup' : 'deliver', cell, shipment: t.id }, tick, t.priority, t.owner)
      if (!jobs.claim(job, w, tick)) { jobs.close(job, 'cancelled'); this.cancel(t.id, '工作格無法使用', true); continue }
      t.job = job.id
      if (!pickup) {
        t.phase = 'deliver'
        const wait = tick - t.picked!
        this.admissions++
        this.gateTicks += wait
        this.gateMax = Math.max(wait, this.gateMax)
      }
    }
  }

  pickup(id: number, w: Worker) {
    const t = this.active.get(id)
    if (!t || t.worker !== w || t.phase !== 'pickup' || !t.source || !t.sourceReserved
      || w.cargo || distance(t.source, w.cell) !== 0 || w.state !== 'Working' || t.job !== w.jobId) return false
    if (t.version !== this.version) {
      if (!t.probe) t.probe = this.s.routes.probe({ start: w.cell, target: t.entrance, profile: 'carrier' },
        this.s.tick, result => {
          t.probe = undefined
          if (result.path) t.version = this.version
          else this.cancel(id, '取貨前載重路線失效', true)
        })
      return 'wait'
    }
    return this.s.changes.take(t.source, t.amount, () => {
      w.cargo = { kind: t.kind, amount: t.amount }
      this.origins.set(w, t.source!)
      t.sourceReserved = false
      t.picked = this.s.tick
      t.phase = 'carrying'
      t.job = undefined
      this.ledger.verify()
    })
  }

  deliver(id: number, w: Worker) {
    const t = this.active.get(id)
    if (!t || t.phase !== 'deliver' || t.worker !== w || w.cargo?.kind !== t.kind || w.cargo.amount !== t.amount
      || w.state !== 'Working' || t.job !== w.jobId || distance(w.cell, t.entrance) !== 0
      || !t.store.receive(t.id, t.kind, t.amount)) return false
    w.cargo = null
    this.ledger.delivered[t.kind] += t.amount
    this.close(t, 'completed', '完成交付')
    return true
  }

  destroy() {
    for (const id of this.active.keys()) this.cancel(id, '切換世界')
    this.history.length = 0
    this.pending.clear()
    this.retry.clear()
    this.lastStore.clear()
    this.rejected.clear()
    this.origins.clear()
  }
}
