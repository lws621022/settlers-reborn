import { ref } from '../../core/records'
import defs from '../../data/buildings.json'
import { distance, index, neighbors } from '../../world/hex'
import type { Building } from '../../world/model'
import type { Logistics } from '../logistics/system'
import type { Warehouse } from '../logistics/inventory'
import type { Site } from '../construction/system'
import type { Job } from '../workers/jobs'
import type { Worker } from '../workers/model'
import { aquifer, entries, recipes, toolFor, type Recipe } from './recipes'

export interface Factory {
  site: Site
  supply: Warehouse
  product: Warehouse
  recipe: Recipe
  paused: boolean
  priority: number
  slots: number
  progress: number
  started: number
  activeTicks: number
  missingInputs: number
  missingStaff: number
  blocked: number
  lastTick: number
  retry: number
  switching?: string
}

type Setting = 'priority' | 'slots' | 'pause' | 'recipe'
export class ProductionSystem {
  readonly plants = new Map<number, Factory>()
  private readonly orders: { id: number; key: Setting; value: string | number }[] = []

  constructor(private l: Logistics) {}
  private get s() {
    return this.l.s
  }

  checkpoint() {
    return {
      orders: this.orders,
      plants: [...this.plants.values()].map(({ site, supply, product, recipe, ...p }) => ({
        ...p,
        site: site.building.id,
        supply: supply.id,
        product: product.id,
        recipe: recipe.id,
      })),
    }
  }

  resume(data: ReturnType<ProductionSystem['checkpoint']>, ports: Map<number, Warehouse>) {
    for (const order of data.orders) this.orders.push(order)
    for (const v of data.plants)
      this.plants.set(v.site, {
        ...v,
        site: ref(this.l.construction.sites, v.site),
        supply: ref(ports, v.supply),
        product: ref(ports, v.product),
        recipe: recipes[v.recipe],
      })
  }

  open(b: Building) {
    const recipe = recipes[defs[b.kind].production]
    if (!recipe || recipe.building !== b.kind) return
    const site = this.l.construction.sites.get(b.id)
    if (!site) return
    if (
      this.l.modern &&
      ['miner', 'smelter', 'fisher', 'keeper', 'butcher', 'armourer'].includes(recipe.role)
    )
      this.l.shipping.allocation.state.enabled = true
    const supply = this.l.open(b, recipe.inputCapacity, 'input')
    const product = this.l.open(b, recipe.outputCapacity, 'output')
    const units = entries(recipe.inputs).reduce((n, [, qty]) => n + qty, 0)
    for (const [k, n] of entries(recipe.inputs))
      supply.limit[k] = Math.floor(recipe.inputCapacity / units) * n
    this.plants.set(b.id, {
      site,
      supply,
      product,
      recipe,
      priority: recipe.priority,
      slots: recipe.maxWorkers,
      paused: recipe.paused,
      progress: 0,
      started: this.s.tick,
      activeTicks: 0,
      missingInputs: 0,
      missingStaff: 0,
      blocked: 0,
      lastTick: -1,
      retry: 0,
    })
    this.staff()
  }

  remove(id: number) {
    this.l.industry.forget(id)
    if (this.plants.delete(id)) this.staff()
  }

  request(id: number, key: Setting, value: string | number = 0) {
    this.orders.push({ id, key, value })
  }

  staff() {
    const plants = [...this.plants.values()].sort((a, b) => b.priority - a.priority)
    const legacy = !this.l.modern
    const used = new Set<number>()
    for (const p of plants) {
      const { site: a, recipe: r } = p
      const workers = this.s.workers.filter(
        (w) =>
          w.owner === a.building.owner &&
          (legacy
            ? w.profession === 'general'
            : w.profession === r.role && w.tool === toolFor(r.role) && !used.has(w.id))
      )
      if (legacy) {
        a.operators.clear()
        workers.forEach((w, i) => {
          if (plants[i % plants.length] === p) a.operators.add(w.id)
        })
      } else {
        // Preserve on-duty workers. Distance breaks ties only for vacant slots.
        const eligible = workers.sort(
          (x, y) =>
            Number(a.operators.has(y.id)) - Number(a.operators.has(x.id)) ||
            distance(x.cell, a.building) - distance(y.cell, a.building) ||
            x.id - y.id
        )
        a.operators.clear()
        if (!p.paused)
          for (const w of eligible.slice(0, p.slots)) {
            a.operators.add(w.id)
            used.add(w.id)
          }
      }
      for (const id of a.jobs) {
        const job = this.s.jobs.all.get(id)
        if (job?.task.kind === 'craft' && !a.operators.has(job.workerId!)) this.s.cancel(id)
      }
      p.supply.paused = p.paused || !!p.switching || !a.operators.size
      if (p.supply.paused && p.supply.reserved) this.l.shipping.unlink(p.supply)
    }
  }

  status(p: Factory) {
    if (p.switching) return '切換中 · 等候退料'
    if (p.paused) return '已暫停'
    if (!p.site.operators.size) return this.l.population?.shortage(p.recipe.role) ? '缺工具' : '缺工'
    if (p.recipe.condition === 'aquifer' && !aquifer(this.s.changes.world, p.site.building)) return '水源不足'
    if (p.recipe.condition === 'vein' || p.recipe.condition === 'shore') {
      const reason = this.l.industry.status(p)
      if (reason) return reason
    }
    if (p.product.available < entries(p.recipe.outputs).reduce((n, [, v]) => n + v, 0)) return '輸出已滿'
    if (entries(p.recipe.inputs).some(([k, n]) => p.supply.stock[k] < n))
      return p.recipe.condition === 'vein' ? '礦工缺糧' : '缺原料'
    if (p.retry > this.s.tick) return '工作格受阻'
    return p.lastTick >= this.s.tick - 1 ? '生產中' : '等待到崗'
  }

  update() {
    for (const { id, key, value } of this.orders) {
      const p = this.plants.get(id)
      if (!p) continue
      if (key === 'pause') p.paused = !p.paused
      if (key === 'slots' && typeof value === 'number' && Number.isInteger(value))
        p.slots = Math.max(0, Math.min(value, p.recipe.maxWorkers))
      if (key === 'priority' && typeof value === 'number' && Number.isInteger(value))
        p.supply.priority = p.priority = Math.max(-2, Math.min(value, 2))
      if (key === 'recipe') {
        const r = recipes[value]
        // Tool orders share the same buffer and materials. Never silently convert existing input.
        if (
          !r ||
          p.recipe === r ||
          r.building !== p.site.building.kind ||
          p.switching ||
          r.inputCapacity !== p.supply.capacity ||
          r.outputCapacity !== p.product.capacity
        )
          continue
        for (const job of p.site.jobs) this.s.cancel(job)
        p.progress = 0
        if (JSON.stringify(r.inputs) !== JSON.stringify(p.recipe.inputs)) {
          // Stop incoming orders first. Carriers keep picked goods for a new delivery.
          p.switching = r.id
          this.l.shipping.unlink(p.supply)
        } else p.recipe = r
      }
    }
    if (this.orders.length) this.staff()
    this.orders.length = 0
    for (const p of this.plants.values()) {
      if (p.switching && !p.supply.reserved) {
        // Relabel unprocessed stock as outgoing returns in the same building.
        for (const [kind] of entries(p.recipe.inputs)) {
          const n = Math.min(p.product.available, p.supply.stock[kind])
          if (n) {
            p.supply.stock[kind] -= n
            p.product.stock[kind] += n
          }
        }
        if (!entries(p.recipe.inputs).some(([k]) => p.supply.stock[k])) {
          p.recipe = recipes[p.switching]
          delete p.switching
          for (const [k] of entries(p.supply.limit)) p.supply.limit[k] = 0
          const units = entries(p.recipe.inputs).reduce((a, [, n]) => a + n, 0)
          for (const [k, n] of entries(p.recipe.inputs))
            p.supply.limit[k] = Math.floor(p.supply.capacity / units) * n
          this.staff()
        }
      }
      const state = this.status(p)
      if (state === '缺原料' || state === '礦工缺糧') p.missingInputs++
      if (state === '缺工' || state === '缺工具') p.missingStaff++
      if (state === '輸出已滿') p.blocked++
    }
  }

  dispatch(a: Site, free: Worker[]) {
    const p = this.plants.get(a.building.id)
    if (!p || a.jobs.size >= p.slots || !['等待到崗', '生產中'].includes(this.status(p))) return
    const { building: b } = a
    const {
      jobs,
      changes: { world },
      tick,
    } = this.s
    const cells =
      p.recipe.condition === 'shore'
        ? this.l.industry.shore(p)
        : b.footprint
            .flatMap((c) => neighbors(world, c))
            .filter(
              (c) => !this.l.entrance(c) && jobs.policy.canStand(c) && !world.goods.has(index(world, c))
            )
    const workers = free
      .filter((w) => !w.jobId && a.operators.has(w.id))
      .sort((x, y) => distance(b, x.cell) - distance(b, y.cell) || x.id - y.id)
    for (const w of workers) {
      if (a.jobs.size >= p.slots) break
      const cell = cells
        .filter((c) => !jobs.spots.has(index(world, c)))
        .sort((x, y) => distance(w.cell, x) - distance(w.cell, y))[0]
      if (!cell) break
      const j = jobs.add(
        {
          kind: 'craft',
          buildingId: b.id,
          cell,
          role: this.l.modern ? p.recipe.role : 'general',
          tool: this.l.modern ? p.recipe.tool || null : null,
        },
        tick,
        5 + p.priority,
        b.owner
      )
      if (jobs.claim(j, w, tick)) {
        a.jobs.add(j.id)
        if (!this.l.industry.reserve(p, j)) this.s.cancel(j.id)
      } else jobs.close(j, 'cancelled')
    }
  }

  work(w: Worker, j: Job) {
    const t = j.task
    if (t.kind !== 'craft') return false
    const p = this.plants.get(t.buildingId)
    if (
      !p ||
      !p.site.jobs.has(j.id) ||
      !p.site.operators.has(w.id) ||
      w.jobId !== j.id ||
      w.state !== 'Working' ||
      w.profession !== t.role ||
      w.tool !== t.tool ||
      distance(t.cell, w.cell) ||
      !['等待到崗', '生產中'].includes(this.status(p))
    )
      return false
    if (p.lastTick !== this.s.tick) p.activeTicks++
    p.lastTick = this.s.tick
    if (++p.progress < (this.s.match?.work(this.s,p.recipe.id,p.recipe.work)??p.recipe.work)) return 'again' as const
    if (!this.l.ledger.convert(j, p.recipe, p.supply, p.product, () => this.l.industry.extract(p, j))) {
      p.progress--
      return false
    }
    p.progress = 0
    p.site.batches++
    return true
  }
}
