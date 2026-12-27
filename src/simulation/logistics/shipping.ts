import cfg from '../../data/industry.json'
import {Allocation} from './allocation'
import { loadMap, pick, ref } from '../../core/records'
import type { Probe } from '../workers/routing'
import type { Result } from '../../navigation/pathfinder'
import rules from '../../data/logistics.json'
import { distance, index, type Cell } from '../../world/hex'
import type { Material, Pile } from '../../world/model'
import type { WorkerSystem } from '../workers/system'
import type { Worker } from '../workers/model'
import { Gate } from './gate'
import { materials, supported, type Ledger, Warehouse } from './inventory'

interface Supply extends Cell {
  id: number
  reserved: number
  inventory: Warehouse
}
type Source = Pile | Supply
const inventory = (p: Source) => 'inventory' in p ? p.inventory : undefined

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
  near?: number
  stalled?: number
  source?: Source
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
  readonly allocation:Allocation
  private serial = 0
  private readonly retry = new Map<number, number>()
  readonly pending = new Map<number, Demand>()
  private readonly lastStore = new Map<number, Warehouse>()
  private readonly rejected = new Map<number, Warehouse>()
  private readonly assigned = new Map<Worker, Shipment>()
  private readonly origins = new Map<Worker, Source>()
  readonly active = new Map<number, Shipment>()
  readonly history: Shipment[] = []
  readonly priorities = Object.fromEntries(materials.map(k => [k, rules.materials[k].priority])) as Record<Material, number>
  readonly service = { ...rules.service }
  private gate: Gate
  private readonly retries = new Map<string, number>()
  private readonly waitingSince = new Map<string, number>()
  private doorOrder = 0
  completed = 0
  failed = 0
  cancelled = 0
  loadedReassignments = 0
  gateTicks = 0
  gateMax = 0
  admissions = 0
  version = 0

  constructor(private s: WorkerSystem, private stores: Warehouse[], private ledger: Ledger) {
    this.allocation=new Allocation(stores)
    this.allocation.state.enabled=s.changes.world.generatorVersion===3
    this.gate = new Gate(s)
    s.routes.onProbe = (probe,result) => this.resolveProbe(probe,result)
  }

  private resolveProbe({shipment,purpose}:Probe, result:Result) {
    const t = this.active.get(shipment)
    if (!t) return
    t.probe = undefined
    if (!result.path) {
      this.cancel(t.id, purpose==='check' ? '無載重路線' : '取貨前載重路線失效', true)
      return
    }
    t.version=this.version
    if (purpose==='check') {
      t.phase=t.sourceReserved?'pickup':'carrying'
      if (!t.sourceReserved) t.picked=this.s.tick
    }
  }

  checkpoint() {
    // A load can outlive its source. Preserve provenance without resurrecting any stock.
    const source = (p:Source) => {
      if ('inventory' in p) return { type:'port' as const, ...pick(p,'col','row','reserved'), port:p.inventory.id,
        retired:this.stores.includes(p.inventory)?undefined:p.inventory.building }
      return { type:'pile' as const, pile:p.id, gone:this.current(p)?undefined:p }
    }
    const live = (map: Map<number,Warehouse>) => [...map].filter(([,b])=>this.stores.includes(b))
      .map(([id,b])=>[id,b.id] as const)
    return {allocation:this.allocation.state,serial:this.serial, doorOrder:this.doorOrder,
      ...pick(this,'priorities','service','completed','cancelled','failed','gateTicks','gateMax',
        'admissions','loadedReassignments','version'),
      retry:[...this.retry], retries:[...this.retries], waitingSince:[...this.waitingSince],
      lastStore:live(this.lastStore),rejected:live(this.rejected),
      origins:[...this.origins].map(([w,p])=>({worker:w.id,source:source(p)})),
      pending:[...this.pending.values()].map(({source:p,...bid})=>({...bid,source:source(p)})),
      active:[...this.active.values()].map(({source:p,worker,store,...t})=>({
        ...t, job:t.job && this.s.jobs.all.has(t.job)?t.job:undefined,
        source:p && source(p),worker:worker.id,store:store.id
      })) }
  }

  resume(data:ReturnType<Shipping['checkpoint']>,ports:Map<number,Warehouse>,workers:Map<number,Worker>) {
    const {allocation,retry,retries,waitingSince,lastStore,rejected,origins,pending,active,...state}=data
    this.allocation.state=allocation
    Object.assign(this,state)
    const piles=new Map([...this.s.changes.world.goods.values()].map(p=>[p.id,p]))
    const source=(p:typeof data.origins[number]['source']):Source=>{
      if(p.type==='pile') return p.gone ?? ref(piles,p.pile)
      const inventory=p.retired?new Warehouse(p.retired,0,p.port,'output'):ref(ports,p.port)
      if(p.retired) inventory.active=false
      return {inventory,id:-p.port,...pick(p,'col','row','reserved')}
    }
    loadMap(this.retry,retry)
    loadMap(this.retries,retries)
    loadMap(this.waitingSince,waitingSince)
    for(const [id,b] of lastStore) this.lastStore.set(id,ref(ports,b))
    for(const [id,b] of rejected) this.rejected.set(id,ref(ports,b))
    for(const o of origins) this.origins.set(ref(workers,o.worker),source(o.source))
    for(const b of pending) {
      const pile=source(b.source)
      if('inventory' in pile) throw Error('待運物資來源無效')
      this.pending.set(pile.id,{...b,source:pile})
    }
    for(const v of active) {
      const worker=ref(workers,v.worker)
      const t={...v,worker,store:ref(ports,v.store),source:v.source && source(v.source)}
      this.active.set(t.id,t)
      this.assigned.set(worker,t)
    }
  }

  invalidate() { this.gate.reset(); this.version++ }
  unlink(b: Warehouse) {
    for (const t of this.active.values()) {
      if (t.store === b || (t.sourceReserved && t.source && inventory(t.source) === b)) this.cancel(t.id, '建築停止收發')
    }
  }

  get(w: Worker) { return this.assigned.get(w) }

  private current(p: Source) {
    if ('inventory' in p) return p.inventory.active
    const { world } = this.s.changes
    return world.goods.get(index(world, p))?.id === p.id
  }

  private close(t: Shipment, phase: 'completed' | 'cancelled' | 'failed', reason: string) {
    if (!this.active.delete(t.id)) return
    this.assigned.delete(t.worker)
    this[phase]++
    if (t.probe) this.s.routes.cancelProbe(t.probe)
    if (t.sourceReserved && t.source) {
      if ('inventory' in t.source) {
        t.source.inventory.withdrawals.delete(t.id)
        t.source.reserved = 0
      } else if (this.current(t.source)) this.s.changes.reserve(t.source, -t.amount)
    }
    t.store.receipts.delete(t.id)
    t.capacityReserved = t.sourceReserved = false
    t.phase = phase
    t.reason = reason
    if(phase==='completed'&&this.allocation.state.enabled&&t.store.port==='input')this.allocation.share(t.store.id,t.kind).sent+=t.amount
    if (phase !== 'completed') {
      this.lastStore.set(t.worker.id, t.store)
      if (t.source && 'inventory' in t.source) {
        this.retries.set(t.source.id + ':' + t.kind + ':' + t.store.id, this.s.tick + (this.allocation.state.enabled&&phase==='failed'?cfg.cooldown:rules.retryTicks))
      } else if (t.source) {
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

  private start(w: Worker, kind: Material, amount: number, source?: Source, target?: Warehouse) {
    const { tick, changes, routes, finder } = this.s
    const carrier = finder.policy('carrier')
    const from = source ?? w.cell
    if (!carrier.canStand(from)) return false
    const previous = source ? this.rejected.get(source.id) : this.lastStore.get(w.id)
    const options = this.stores.filter(b => (!target || target === b) && b.owner === w.owner && b.needs(kind) >= amount && this.allocation.allowed(b,kind))
      .sort((a, b) => Number(a === previous) - Number(b === previous)
        || this.rank(b) - this.rank(a) || this.allocation.compare(a,b,kind)
        || (this.s.coordinated? 3*(a.receipts.size-b.receipts.size):0) || distance(from, a.building) - distance(from, b.building))
    for (const store of options) {
      if (store.receipts.size >= (this.s.coordinated?this.s.doorLimit:rules.inboundPerDoor) * store.building.entrances.length) continue
      const doors = store.building.entrances.filter(e => carrier.canStand(e))
      const entrance = doors[this.doorOrder++ % doors.length]
      if (!entrance) continue
      const id = (source && this.pending.get(source.id)?.id) ?? ++this.serial
      if (!store.book(id, kind, amount)) continue
      if (source && !('inventory' in source ? source.inventory.reserveOut(id, kind) : changes.reserve(source, amount))) { store.receipts.delete(id); return false }
      const t: Shipment = { id, worker: w, owner: w.owner, kind, amount, source: source ?? this.origins.get(w),
        store, entrance, sourceReserved: !!source, capacityReserved: true, phase: 'checking',
        version: this.version, priority: this.priorities[kind] }
      if (!source) this.loadedReassignments++
      this.active.set(id, t)
      this.assigned.set(w, t)
      t.probe = routes.probe({ start: pick(from,'col','row'), target: entrance, profile:'carrier' },
        tick, {shipment:id,purpose:'check'})
      this.ledger.verify()
      return true
    }
    return false
  }

  private rank(b: Warehouse) { return this.service[b.port] + b.priority }

  /** Only one inbound job per work cell. Age grows without bound relative to the adjustable priority. */
  dispatch(free: Worker[]) {
    const { changes: { world }, tick, jobs } = this.s
    const porters = free.filter(w => w.profession === 'porter' && !this.assigned.has(w))
    for (const w of porters) if (w.cargo) this.start(w, w.cargo.kind, w.cargo.amount)
    if (!porters.some(w => !w.cargo)) return
    for (const [id, bid] of this.pending) if (!this.current(bid.source)) this.pending.delete(id)
    const waiting: Demand[] = []
    for (const [cell, pile] of world.goods) {
      if (pile.owner!==this.s.owner || !supported(pile.kind) || pile.amount <= pile.reserved || tick < (this.retry.get(pile.id) ?? 0)
        || jobs.spots.has(cell)) continue
      const bid: Demand = this.pending.get(pile.id) ?? {
        id: ++this.serial, phase: 'waiting', source: pile, kind: pile.kind, amount: 1,
        owner: pile.owner, created: tick, priority: this.priorities[pile.kind],
      }
      bid.priority = this.priorities[bid.kind]
      this.pending.set(pile.id, bid)
      waiting.push(bid)
    }
    const destinations = this.stores.filter(b => b.active && !b.paused && b.available > 0)
    const ranks = new Map<string,number>()
    const rank = (k: Material, owner: number) => {
      const key = k+':'+owner
      let score = ranks.get(key)
      if (score===undefined) {
        score = Math.max(-100,...destinations.filter(b => b.owner===owner && b.needs(k)).map(b=>this.rank(b)))
        ranks.set(key,score)
      }
      return score
    }
    // Reserve regular dispatch windows for current demand. Other windows still age without a cap.
    const urgent = this.s.logistics?.modern && Math.floor(tick / rules.dispatchTicks) % rules.urgentInterval === 0
    const age = (since:number) => (tick-since)/rules.priorityAgeTicks
    const score = (bid: Demand) => bid.priority + rank(bid.kind, bid.owner) + (urgent ? Math.min(1,age(bid.created)) : age(bid.created))
    waiting.sort((a, b) => score(b) - score(a) || a.source.id - b.source.id)
    const requests: { source: Source; kind: Material; owner: number; score: number; to?: Warehouse; key?: string }[] =
      waiting.map(d => ({ ...d, score: score(d) }))
    for (const b of this.stores) {
      if (!b.active || (b.port !== 'warehouse' && b.port !== 'output')) continue
      if(this.s.coordinated&&b.withdrawals.size>=6)continue
      const doors = b.building.entrances.filter(e => this.s.finder.policy('carrier').canStand(e))
      if (!doors.length) continue
      for (const kind of materials) {
        if (!b.free(kind)) continue
        const key = -b.id + ':' + kind
        const to = destinations.filter(d => d.owner === b.owner && d.building !== b.building && (!this.s.coordinated||d.receipts.size<this.s.doorLimit)&& d.needs(kind) && this.allocation.allowed(d,kind)
          && (b.port === 'output' || d.port !== 'warehouse')
          && tick >= (this.retries.get(key + ':' + d.id) ?? 0))
          .sort((x, y) => this.rank(y) - this.rank(x) || this.allocation.compare(x,y,kind) || (this.s.coordinated?3*(x.receipts.size-y.receipts.size):0) || distance(x.building, b.building) - distance(y.building, b.building))[0]
        if (!to) continue
        const since = this.waitingSince.get(key) ?? tick
        this.waitingSince.set(key, since)
        const p = doors[(Math.floor(tick / rules.dispatchTicks) + b.id) % doors.length]
        const source = { ...p, id: -b.id, reserved: 1, inventory: b }
        requests.push({ source, kind, owner: b.owner, to, key,
          score: this.priorities[kind] + this.rank(to) + this.allocation.bonus(b) + (urgent ? Math.min(1,age(since)) : age(since)) })
      }
    }
    for (const { source: pile, kind, owner, to, key } of requests.sort((a, b) => b.score - a.score)) {
      let w:Worker|undefined, nearest=Infinity
      for (const p of porters) {
        if (p.cargo || this.assigned.has(p) || p.owner!==owner) continue
        const d=distance(p.cell,pile)
        if (d<nearest || (d===nearest && w && p.lastJob<w.lastJob)) { w=p; nearest=d }
      }
      if (!w && this.s.logistics?.modern && !porters.some(x=>!x.cargo && !this.assigned.has(x))) break
      if (w && this.start(w, kind, 1, pile, to)) {
        if (key) this.waitingSince.delete(key)
        this.pending.delete(pile.id)
        this.rejected.delete(pile.id)
        this.retry.delete(pile.id)
      }
    }
  }

  assignLegs() {
    const { jobs, tick, changes: { world } } = this.s
    const queue = [...this.active.values()].sort((a, b) => (a.near ?? tick) - (b.near ?? tick) || a.id - b.id)
    for (const t of queue) {
      const w = t.worker
      if (w.jobId || w.state !== 'SeekingJob' || t.probe) continue
      const pickup = t.phase === 'pickup'
      if (!pickup && t.phase !== 'carrying') continue
      const goal = pickup ? t.source! : t.entrance
      const cell = pickup && !inventory(t.source!) ? goal : this.gate.target(t, goal)
      if (!cell || jobs.spots.has(index(world, cell))) continue
      const stage = distance(cell, goal) > 0
      const job = jobs.add({ kind: stage ? 'approach' : pickup ? 'pickup' : 'deliver', cell: { col: cell.col, row: cell.row }, shipment: t.id }, tick, t.priority, t.owner)
      if (!jobs.claim(job, w, tick)) { jobs.close(job, 'cancelled'); this.cancel(t.id, '工作格無法使用', true); continue }
      t.job = job.id
      t.stalled = undefined
      if (!stage && !pickup) {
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
        this.s.tick, {shipment:id,purpose:'recheck'})
      return 'wait'
    }
    const transfer = () => {
      t.near = undefined
      if (t.source && 'inventory' in t.source) t.source.reserved = 0
      w.cargo = { kind: t.kind, amount: t.amount }
      this.origins.set(w, t.source!)
      t.sourceReserved = false
      t.picked = this.s.tick
      t.phase = 'carrying'
      t.job = undefined
      this.ledger.verify()
    }
    return 'inventory' in t.source ? t.source.inventory.take(id, t.kind, transfer)
      : this.s.changes.take(t.source, t.amount, transfer)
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

  /** Cross-check claim identities independently from the physical units in Ledger. */
  audit() {
    const byPile = new Map<number, number>()
    for (const t of this.active.values()) {
      const r = t.store.receipts.get(t.id)
      if (t.owner!==this.s.owner || t.store.owner!==t.owner || t.worker.owner!==t.owner || !t.capacityReserved || !t.store.active || !r || r.kind !== t.kind || r.amount !== t.amount
        || this.get(t.worker) !== t) throw Error('Invalid destination reservation')
      if (!t.sourceReserved) {
        if (t.worker.cargo?.kind !== t.kind || t.worker.cargo.amount !== t.amount) throw Error('Missing load')
      } else if (!t.source || !this.current(t.source) || t.worker.cargo) throw Error('Invalid source')
      else if ('inventory' in t.source) {
        if (t.source.inventory.withdrawals.get(t.id) !== t.kind) throw Error('Missing withdrawal')
      } else byPile.set(t.source.id, (byPile.get(t.source.id) ?? 0) + t.amount)
    }
    for (const p of this.s.changes.world.goods.values()) {
      if (p.owner!==this.s.owner) continue
      if ((byPile.get(p.id) ?? 0) !== p.reserved) throw Error('Orphaned pile reservation')
    }
    for (const b of this.stores) {
      for (const id of b.receipts.keys()) if (this.active.get(id)?.store !== b) throw Error('Orphaned receipt')
      for (const id of b.withdrawals.keys()) {
        const t = this.active.get(id)
        if (!t?.sourceReserved || !t.source || inventory(t.source) !== b) throw Error('Orphaned withdrawal')
      }
      if ((b.port === 'site' || b.port === 'input') && materials.some(k => b.stock[k] + b.incoming(k) > b.limit[k])) throw Error('Excess construction delivery')
    }
  }

  destroy() {
    for (const id of this.active.keys()) this.cancel(id, '切換世界')
    this.s.routes.onProbe = undefined
    this.history.length = 0
    this.pending.clear()
    this.retry.clear()
    this.lastStore.clear()
    this.rejected.clear()
    this.origins.clear()
  }
}
