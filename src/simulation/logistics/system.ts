import military from '../../data/military.json'
import territory from '../../data/territory.json'
import { refill } from './sandbox'
import { Industry } from '../economy/industry'
import industryConfig from '../../data/industry.json'
import { loadMap } from '../../core/records'
import { survey } from '../economy/opening'
import { ProductionSystem } from '../economy/production'
import { Population } from '../economy/population'
import { Cultivation } from '../economy/cultivation'
import config from '../../data/economy.json'
import { toolFor } from '../economy/recipes'
import rules from '../../data/logistics.json'
import { distance, index, type Cell } from '../../world/hex'
import type { WorkerSystem } from '../workers/system'
import type { Job } from '../workers/jobs'
import type { Profession, Worker } from '../workers/model'
import { facing } from '../workers/traffic'
import { Construction } from '../construction/system'
import type { Building } from '../../world/model'
import defs from '../../data/buildings.json'
import { Ledger, supported, Warehouse, type Port } from './inventory'
import { Shipping } from './shipping'
import { Harvest } from './harvest'

export class Logistics {
  readonly industry: Industry
  readonly modern: boolean
  readonly production: ProductionSystem
  readonly population?: Population
  readonly cultivation?: Cultivation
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

  constructor(readonly s: WorkerSystem, staff: Partial<Record<Profession, number>> = rules.staff,
    modern = s.changes.world.generatorVersion >= config.generatorVersion, restoring=false, initial?: import('../../world/atlas').Allowance) {
    if (s.logistics) throw new Error('Duplicate logistics system')
    const roster = Object.entries(staff).flatMap(([role, count]) => Array<Profession>(count).fill(role as Profession))
    if (roster.length) s.workers.forEach((w, i) => { w.profession = roster[i % roster.length] })
    this.modern = modern
    s.jobs.requireTools = modern
    this.industry = new Industry(this, restoring)
    this.construction = new Construction(this)
    this.production = new ProductionSystem(this)
    if (!restoring) this.sync()
    if (!restoring && this.modern) {
      for (const w of s.workers) w.tool = toolFor(w.profession)
      const hall = this.stores[0]
      if (hall) {
        Object.assign(hall.stock, initial ?? config.opening)
        if (s.changes.world.generatorVersion === 3) Object.assign(hall.stock, industryConfig.opening)
        if (s.changes.world.generatorVersion === config.generatorVersion) {
          const supply = survey(s)
          hall.stock.log += Math.max(0, config.openingMinimum.log - supply.timber)
          hall.stock.stone += Math.max(0, config.openingMinimum.stone - supply.stone)
        }
      }
    }
    this.ledger = new Ledger(s.changes.world, s.workers, this.ports,s.owner)
    this.shipping = new Shipping(s, this.ports, this.ledger)
    this.harvest = new Harvest(s, this.ledger)
    if (this.modern) {
      this.population = new Population(this)
      this.cultivation = new Cultivation(this)
    }
    // An editor removal must not bypass a managed site's refunds.
    this.stopRemove = s.changes.preventRemoval(b => this.construction.sites.has(b.id))
    this.stop = s.changes.subscribe(({ kind }) => {
      if (kind === 'building') this.sync()
      if(kind==='owner')this.industry.refreshRights()
      if (kind !== 'goods' && kind !== 'owner' && kind !== 'appearance') this.shipping.invalidate()
    })
    this.stopEdits = s.changes.onGoodsEdit((old, next) => {
      // Explicit editor events only. Game production always goes through harvest.
      if ((old??next)?.owner!==s.owner) return
      const kind = old?.kind ?? next?.kind
      if (!kind || !supported(kind)) return
      const delta = (next?.amount ?? 0) - (old?.amount ?? 0)
      if (delta > 0) this.ledger.external[kind] += delta
      else this.ledger.consumed[kind] -= delta
      this.ledger.verify()
    })
    s.logistics = this
  }

  checkpoint() {
    return { industry:this.industry.state,modern:this.modern,serial:this.serial,cancelIds:[...this.cancelIds],
      ports:this.ports.map(b=>b.checkpoint()),construction:this.construction.checkpoint(),
      production:this.production.checkpoint(),population:this.population?.checkpoint(),
      cultivation:this.cultivation?.checkpoint(),ledger:this.ledger.checkpoint(),
      shipping:this.shipping.checkpoint(),harvest:this.harvest.checkpoint() }
  }

  static resume(s:WorkerSystem,data:ReturnType<Logistics['checkpoint']>) {
    const l=new Logistics(s,{},data.modern,true)
    const people=loadMap(new Map<number,Worker>(),s.workers.map(w=>[w.id,w]))
    const buildings=loadMap(new Map<number,Building>(),s.changes.world.buildings.filter(b=>b.owner===s.owner).map(b=>[b.id,b]))
    const ports=new Map<number,Warehouse>()
    l.serial=data.serial
    for(const id of data.cancelIds) l.cancelIds.add(id)
    for(const item of data.ports) {
      const p=Warehouse.resume(item,buildings)
      if(ports.has(p.id)) throw Error('重複的收發端')
      ports.set(p.id,p)
      l.ports.push(p)
      if(p.port==='warehouse') l.stores.push(p)
    }
    l.construction.resume(data.construction,buildings,ports)
    l.production.resume(data.production,ports)
    l.cultivation?.resume(data.cultivation!)
    l.population?.resume(data.population!,people)
    l.ledger.resume(data.ledger)
    l.shipping.resume(data.shipping,ports,people)
    l.harvest.resume(data.harvest)
    l.industry.resume(data.industry)
    return l
  }

  open(b: Building, capacity: number, port: Port) {
    const id = this.serial = Math.max(b.id, this.serial + 1)
    const p = new Warehouse(b, capacity, id, port)
    this.ports.push(p)
    if (port === 'warehouse') this.stores.push(p)
    return p
  }

  retire(b: Building) {
    const policy = this.shipping.allocation.state
    policy.shares = policy.shares.filter(row =>
      !this.ports.some(p => p.id === row.port && p.building === b && !p.active))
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
      if (b.owner!==this.s.owner || b.stage || this.ports.some(p => p.active && p.building === b)) continue
      const def = defs[b.kind]
      if (def.warehouse) this.open(b, def.warehouse, 'warehouse')
      if(b.kind==='barracks'){
        const input=this.open(b,military.input,'input')
        input.priority=2
        this.open(b,military.input,'output')
      }
      this.production.open(b)
    }
  }

  entrance(p: Cell) {
    return this.s.changes.world.buildings.some(b => b.entrances.some(e => distance(e, p) === 0))
  }

  cancel(id: number) { this.cancelIds.add(id) }

  validate() {
    refill(this)
    for (const id of this.cancelIds) this.shipping.cancel(id)
    this.cancelIds.clear()
    this.construction.update()
    this.shipping.allocation.update()
    this.industry.update()
    this.population?.update()
    this.cultivation?.update()
    this.production.update()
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
    const free = this.s.workers.filter(w => w.owner===this.s.owner && !w.duty && w.state === 'SeekingJob' && !w.jobId && !this.s.pending(w) && !this.shipping.get(w))
    this.population?.dispatch(free)
    this.shipping.dispatch(free.filter(w=>!w.jobId))
    this.s.frontier?.exploration.dispatch(free)
    this.industry.dispatch(free)
    this.cultivation?.dispatch(free)
    this.construction.dispatch(free.filter(w=>!this.shipping.get(w)))
    this.harvest.dispatch(free)
  }

  hold(w: Worker) {
    return this.modern || !!w.cargo || !!this.shipping.get(w) || (w.profession !== 'general' && (this.s.tick - 1) % rules.dispatchTicks !== 0)
  }

  arrive(w: Worker, j: Job) {
    this.construction.arrive(w, j)
    this.industry.arrive(w, j)
    if(w.profession==='explorer'&&j.task.kind==='move')w.delay=territory.surveyTicks
    this.cultivation?.arrive(w,j)
    if (j.task.kind === 'transfer') w.delay = config.transferTicks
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
    if (this.modern && w.tool !== toolFor(w.profession)) return false
    const t = job.task
    if (t.kind === 'survey') return this.industry.finish(w, job)
    if (t.kind === 'transfer') return this.population?.finish(w,job) ?? false
    if (t.kind === 'craft') return this.production.work(w,job)
    if ('plot' in t) return this.cultivation?.finish(w,job) ?? false
    if (t.kind === 'grade' || t.kind === 'build') return this.construction.work(w, job)
    if (t.kind === 'harvest') return this.harvest.finish(w, job)
    if (t.kind === 'pickup') return this.shipping.pickup(t.shipment, w)
    if (t.kind === 'deliver') return this.shipping.deliver(t.shipment, w)
    return true
  }

  release(job: Job, reason: 'completed' | 'failed' | 'cancelled') {
    const t = job.task
    this.industry.release(job)
    this.construction.releaseJob(job)
    this.population?.release(job,reason)
    this.cultivation?.release(job,reason)
    if (this.modern && t.kind === 'craft' && reason === 'failed') {
      const p = this.production.plants.get(t.buildingId)
      if (p) p.retry = this.s.tick + rules.retryTicks
    }
    if (t.kind === 'harvest') this.harvest.release(job, reason)
    if (reason !== 'completed' && (t.kind === 'pickup' || t.kind === 'deliver' || t.kind === 'approach')) this.shipping.release(t.shipment, reason)
  }

  destroy() {
    this.stop()
    this.stopEdits()
    this.stopRemove()
    this.construction.destroy()
    this.production.plants.clear()
    this.population?.destroy()
    this.cultivation?.destroy()
    this.shipping.destroy()
    this.ports.length = 0
    this.harvest.destroy()
    this.cancelIds.clear()
    this.stores.length = 0
    this.s.jobs.requireTools = false
    this.s.logistics = undefined
  }
}
