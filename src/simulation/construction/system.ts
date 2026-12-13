import defs from '../../data/buildings.json'
import rules from '../../data/logistics.json'
import type { Building, Material, Stage } from '../../world/model'
import { distance, index, neighbors, type Cell } from '../../world/hex'
import type { Worker } from '../workers/model'
import type { Job } from '../workers/jobs'
import { facing } from '../workers/traffic'
import type { Logistics } from '../logistics/system'
import { materials, quantities, sum, Warehouse, type Stock } from '../logistics/inventory'
import { blueprint, placement, type Plan } from './placement'
import { recover } from './recovery'

type State = 'Planned' | 'Clearing' | 'WaitingMaterials' | 'Ready' | 'Building' | 'Completed' | 'Cancelled'
export interface Site {
  building: Building
  state: State
  level: number
  work: number
  paid: Stock
  cost: Stock
  materials: Warehouse
  paused: boolean
  priority: number
  range: number
  jobs: Set<number>
  batches: number
  sawTicks: number
  operators: Set<number>
}

const recipe = rules.saw
const input = recipe.input as Material, output = recipe.output as Material
type Action = 'pause' | 'remove' | 'priority' | 'range'
type Command = { type: 'plan'; kind: Plan; center: Cell } | { type: Action; id: number; value: number }

export class Construction {
  readonly sites = new Map<number, Site>()
  readonly commands: Command[] = []
  private serial: number
  completed = 0
  cancelled = 0
  demolished = 0
  last = 0
  message = ''

  constructor(private l: Logistics) {
    this.serial = Math.max(0, ...this.s.changes.world.buildings.map(b => b.id))
  }

  private get s() { return this.l.s }

  preview(kind: Plan, center: Cell) {
    const building = blueprint(kind, center, this.serial + 1)
    return { building, reason: placement(this.s, building) }
  }

  place(kind: Plan, p: Cell) {
    this.commands.push({ type: 'plan', kind, center: { col: p.col, row: p.row } })
  }

  request(id: number, type: Action, value = 0) { this.commands.push({ id, type, value }) }

  private create(kind: Plan, center: Cell) {
    const { building, reason } = this.preview(kind, center)
    if (reason) { this.message = reason; return }
    const { changes } = this.s
    changes.addBuilding(building)
    const b = changes.buildingAt(center)!
    this.serial = this.last = b.id
    const cost = quantities(defs[kind].cost)
    const port = this.l.open(b, sum(cost), 'site')
    Object.assign(port.limit, cost)
    port.paused = true
    this.sites.set(b.id, { building: b, level: 0, work: 0, batches: 0, sawTicks: 0, operators: new Set(), cost, paid: quantities(),
      materials: port, paused: false, priority: 0, range: defs[kind].range, jobs: new Set(), state: 'Planned' })
    this.message = defs[kind].name + '已放置'
  }

  private release(site: Site, except?: number) {
    for (const id of site.jobs) if (id !== except) this.s.cancel(id)
  }

  private execute(order: Command) {
    if (order.type === 'plan') return this.create(order.kind, order.center)
    const a = this.sites.get(order.id)
    if (!a) return
    const b = a.building
    if (order.type === 'remove') {
      if (!recover(this.l, b, a.paid, () => this.release(a))) {
        this.message = '附近缺少合法堆放空間，請先清出空地再拆除'
        return
      }
      if (a.state === 'Completed') this.demolished++
      else this.cancelled++
      a.state = 'Cancelled'
      this.sites.delete(b.id)
      this.s.changes.removeBuilding(b.id)
      this.l.retire(b)
      if (defs[b.kind].production === 'saw') this.staff(b.owner)
      this.message = defs[b.kind].name + '已移除，剩餘材料已放回地面'
    } else if (order.type === 'range' && defs[b.kind].range && Number.isInteger(order.value)) {
      a.range = Math.min(12, Math.max(1, order.value))
    } else if (order.type === 'priority' && Number.isInteger(order.value)) {
      a.materials.priority = a.priority = Math.max(-2, Math.min(2, order.value))
    } else if (order.type === 'pause' && a.state !== 'Completed') {
      a.paused = !a.paused
      a.materials.paused = a.paused || a.state !== 'WaitingMaterials'
      if (a.paused) {
        this.release(a)
        this.l.shipping.unlink(a.materials)
      }
    }
  }

  update() {
    for (const a of this.sites.values()) {
      if (a.paused) continue
      if (a.state === 'Planned') a.state = 'Clearing'
      if (a.state !== 'WaitingMaterials') continue
      const goods = materials.filter(k => a.materials.stock[k])
      if (goods.join() !== a.building.supplies?.join()) this.s.changes.stage(a.building, 'foundation', goods)
      if (materials.every(k => a.materials.stock[k] === a.cost[k])) {
        a.state = 'Ready'
        a.materials.paused = true
      }
    }
    for (const order of this.commands) this.execute(order)
    this.commands.length = 0
  }

  /** Assign separate shifts before issuing input orders. Only the on-duty worker can process a batch. */
  private staff(owner: number) {
    const mills = [...this.sites.values()].filter(a => a.state === 'Completed' &&
      a.building.owner === owner && defs[a.building.kind].production === 'saw')
    if (!mills.length) return
    for (const mill of mills) mill.operators.clear()
    const workers = this.s.workers.filter(w => w.owner === owner && w.profession === 'general')
    workers.forEach((w, i) => mills[i % mills.length].operators.add(w.id))
    for (const a of mills) {
      for (const id of a.jobs) {
        // Activation runs inside the final builder's completion. Only transfer saw shifts.
        const task = this.s.jobs.all.get(id)
        if (task?.task.kind === 'saw' && task.workerId && !a.operators.has(task.workerId)) this.s.cancel(id)
      }
      this.mill(a).supply.paused = !a.operators.size
    }
  }

  private mill(a: Site) {
    const ports = this.l.ports.filter(p => p.building === a.building && p.active)
    const supply = ports.find(p => p.port === 'input')!
    const product = ports.find(p => p.port === 'output')!
    return { supply, product, ready: supply.stock[input] >= recipe.cost && product.available >= recipe.yield }
  }

  dispatch(free: Worker[]) {
    if (!this.sites.size) return
    const { jobs, tick, changes: { world } } = this.s
    for (const a of [...this.sites.values()].sort((a, b) => b.priority - a.priority || a.building.id - b.building.id)) {
      const b = a.building, def = defs[b.kind]
      const mill = a.state === 'Completed' && def.production === 'saw'
      if (a.paused || (mill ? !this.mill(a).ready : !['Clearing','Ready','Building'].includes(a.state))) continue
      const role = mill ? 'general' : 'builder'
      const limit = mill ? 1 : def.builders
      if (a.jobs.size >= limit) continue
      const eligible = free.filter(w => !w.jobId && w.profession === role && w.owner === b.owner &&
        (!mill || a.operators.has(w.id)))
        .sort((x, y) => distance(b, x.cell) - distance(b, y.cell) || x.id - y.id)
      const cells = b.footprint.flatMap(p => neighbors(world, p)).filter(p =>
        !this.l.entrance(p) && jobs.policy.canStand(p) && !world.goods.has(index(world, p)))
      for (const w of eligible) {
        if (a.jobs.size >= limit) break
        const cell = cells.filter(p => !jobs.spots.has(index(world, p)))
          .sort((x, y) => distance(w.cell, x) - distance(w.cell, y))[0]
        if (!cell) break
        const kind = mill ? 'saw' : a.state === 'Clearing' ? 'grade' : 'build'
        const j = jobs.add({ kind, buildingId: b.id, cell }, tick, 5 + a.priority, b.owner)
        if (jobs.claim(j, w, tick)) a.jobs.add(j.id)
        else jobs.close(j, 'cancelled')
      }
    }
  }

  releaseJob(j: Job) {
    if ('buildingId' in j.task) this.sites.get(j.task.buildingId)?.jobs.delete(j.id)
  }

  arrive(w: Worker, j: Job) {
    const t = j.task
    if (!('buildingId' in t) || t.kind === 'return') return
    const a = this.sites.get(t.buildingId)
    const p = a?.building.footprint.find(n => distance(n, w.cell) === 1)
    if (p) w.direction = facing(w.cell, p)
    w.delay = 1
  }

  /** Only a worker physically at a reserved adjacent spot contributes a unit of work. */
  work(w: Worker, job: Job) {
    const t = job.task
    if (!('buildingId' in t) || t.kind === 'return') return false
    const a = this.sites.get(t.buildingId)
    if (!a || !a.jobs.has(job.id) || a.paused || w.state !== 'Working' || job.workerId !== w.id
      || distance(t.cell, w.cell) || !a.building.footprint.some(n => distance(n, w.cell) === 1)) return false
    const b = a.building, def = defs[b.kind], { changes } = this.s, { ledger } = this.l
    if (t.kind === 'saw') {
      if (!a.operators.has(w.id)) return false
      const { supply, product, ready } = this.mill(a)
      if (!ready) return false
      a.sawTicks++
      if (a.sawTicks < recipe.ticks) return 'again' as const
      supply.stock[input] -= recipe.cost
      product.stock[output] += recipe.yield
      ledger.ingredients[input] += recipe.cost
      ledger.processed[output] += recipe.yield
      a.sawTicks = 0
      a.batches++
      ledger.verify()
      return true
    }
    if (t.kind === 'grade') {
      if (a.state !== 'Clearing') return false
      if (++a.level < def.level) return 'again' as const
      this.release(a, job.id)
      const height = b.footprint.reduce((n, p) => n + changes.world.tiles[index(changes.world, p)].height, 0) / b.footprint.length
      for (const p of b.footprint) changes.setElevation(p, height)
      a.state = 'WaitingMaterials'
      a.materials.paused = false
      return true
    }
    if (a.state === 'Ready') {
      if (!materials.every(k => a.materials.stock[k] === a.cost[k])) return false
      for (const k of materials) {
        a.paid[k] = a.cost[k]
        ledger.built[k] += a.cost[k]
        a.materials.stock[k] = 0
      }
      a.state = 'Building'
      ledger.verify()
    }
    if (a.state !== 'Building') return false
    a.work++
    if (a.work < def.work) {
      const stage = def.stages[1 + Math.floor(3 * a.work / def.work)] as Stage
      if (stage !== b.stage) changes.stage(b, stage, materials.filter(k => a.paid[k] > 0))
      return 'again' as const
    }
    this.release(a, job.id)
    a.state = 'Completed'
    this.completed++
    a.materials.active = false
    this.l.retire(b)
    changes.stage(b, undefined)
    if (def.production === 'saw') this.staff(b.owner)
    ledger.verify()
    return true
  }

  destroy() {
    for (const a of this.sites.values()) this.release(a)
    this.sites.clear()
    this.commands.length = 0
  }
}
