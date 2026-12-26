import cfg from '../../data/industry.json'
import defs from '../../data/buildings.json'
import { distance, index, inBounds, neighbors, type Cell } from '../../world/hex'
import type { Building, Material } from '../../world/model'
import type { Logistics } from '../logistics/system'
import type { Worker } from '../workers/model'
import type { Job } from '../workers/jobs'
import { facing } from '../workers/traffic'
import { batch, deposits, type Deposit } from './deposits'
import { recipes } from './recipes'
import type { Factory } from './production'

export interface Survey extends Cell {
  id: number
  job?: number
  done: boolean
  retry: number
}
export function initialIndustry(nodes: Deposit[]) {
  return { nodes, serial: 0, orders: [] as Cell[], surveys: [] as Survey[] }
}
export type IndustryState = ReturnType<typeof initialIndustry>
const amount = (d: Deposit) => batch(d.kind)
const free = (d: Deposit) => d.left >= (1 + d.claims.length) * amount(d)

export class Industry {
  private get s() {
    return this.l.s
  }
  private get world() {
    return this.s.changes.world
  }
  private claims = new Map<number, Deposit>()
  private local = new Map<number, Deposit[]>()
  state: IndustryState
  constructor(
    private l: Logistics,
    restoring: boolean
  ) {
    this.state = initialIndustry(restoring ? [] : deposits(this.world, (i) => this.world.tiles[i].terrain, 0)
      .filter(d=>this.world.generatorVersion!==5||(d.col<this.world.width/2)===(this.s.hall.col<this.world.width/2)))
  }
  resume(state: IndustryState) {
    this.state = state
    for (const d of state.nodes)
      for (const id of d.claims) {
        if (this.claims.has(id)) throw Error('重複預約資源')
        this.claims.set(id, d)
      }
  }
  refreshRights(){ this.local.clear() }

  private access(d:Deposit,owner:number) {
    return d.kind==='fish'||!this.s.frontier||this.world.tiles[d.id].owner===owner
  }

  request(c: Cell) {
    if (
      !inBounds(this.world, c) ||
      this.s.frontier?.vision.live(c)===false ||
      this.world.tiles[index(this.world, c)].owner !== this.s.owner ||
      !this.s.jobs.policy.canStand(c) ||
      this.l.entrance(c) ||
      !this.l.modern ||
      this.state.surveys.some((o) => !distance(o, c)) ||
      this.state.orders.some((o) => !distance(o, c))
    )
      return false
    this.state.orders.push({ col: c.col, row: c.row })
    return true
  }
  update() {
    const { tick } = this.s
    const state = this.state
    if (tick % 20 === 0)
      for (const d of state.nodes)
        if (d.kind === 'fish' && tick >= d.next) {
          d.next = tick + cfg.fishTicks
          if (d.left < d.capacity) {
            d.renewed++
            d.left++
          }
        }
    for (const c of state.orders) {
      if (state.surveys.some((v) => !distance(c, v))) continue
      state.surveys.push({ ...c, id: ++state.serial, done: false, retry: 0 })
      const pop = this.l.population
      if (pop && !pop.targets.geologist && !pop.pending('geologist')) pop.target('geologist', 1)
    }
    state.orders.length = 0
  }
  dispatch(freeWorkers: Worker[]) {
    for (const order of this.state.surveys) {
      if (order.done || order.job || order.retry > this.s.tick) continue
      const w = freeWorkers.find((a) => !a.jobId && a.profession === 'geologist')
      if (!w) return
      const { jobs, tick } = this.s
      if (!jobs.policy.canStand(order) || this.world.tiles[index(this.world, order)].owner !== w.owner) {
        this.state.surveys.splice(this.state.surveys.indexOf(order), 1)
        return
      }
      const cell = { col: order.col, row: order.row }
      if (jobs.spots.has(index(this.world, cell))) continue
      const j = jobs.add({ kind: 'survey', cell, order: order.id }, tick, 5, w.owner)
      if (jobs.claim(j, w, tick)) order.job = j.id
      else jobs.close(j, 'cancelled')
    }
  }
  arrive(w: Worker, j: Job) {
    if (j.task.kind === 'survey') w.delay = cfg.surveyTicks
    const d = this.claims.get(j.id)
    if (d?.kind === 'fish') w.direction = facing(w.cell, d)
  }
  finish(w: Worker, j: Job) {
    const order = this.state.surveys.find((o) => o.job === j.id)
    if (
      !order ||
      order.done ||
      w.profession !== 'geologist' ||
      distance(w.cell, order) ||
      w.state !== 'Working' ||
      this.world.tiles[index(this.world, order)].owner !== w.owner
    )
      return false
    order.done = true
    for (const d of this.state.nodes)
      if (this.access(d,w.owner) && distance(d, order) <= cfg.probeRadius) d.known = true
    this.local.clear()
    return true
  }
  release(j: Job) {
    if (j.task.kind === 'survey') {
      const o = this.state.surveys.find((a) => a.job === j.id)
      if (o) {
        delete o.job
        o.retry = this.s.tick + cfg.cooldown
      }
    }
    const d = this.claims.get(j.id)
    if (d) {
      d.claims.splice(d.claims.indexOf(j.id), 1)
      this.claims.delete(j.id)
    }
  }
  near(b: Building, range = defs[b.kind].range) {
    const recipe = recipes[defs[b.kind].production]
    return this.state.nodes.filter(
      (d) =>
        this.access(d,b.owner) &&
        d.known &&
        recipe?.outputs[d.kind] &&
        distance(d, b) <= Math.min(range, d.kind === 'fish' ? range : d.radius)
    )
  }
  private shores(b: Building, d: Deposit) {
    return neighbors(this.world, d).filter(
      (c) =>
        this.world.tiles[index(this.world, c)].owner === b.owner &&
        !b.footprint.concat(b.entrances).some((e) => !distance(e, c)) &&
        !this.l.entrance(c) &&
        this.s.jobs.policy.canStand(c) &&
        !this.world.goods.has(index(this.world, c))
    )
  }
  placement(b: Building, blocked: Set<number>) {
    const r = recipes[defs[b.kind].production]
    if (r?.condition === 'vein' && !this.near(b).some((d) => this.s.frontier?.vision.live(d)!==false && d.left >= amount(d)))
      return '附近沒有已探明且可開採的對應礦脈'
    if (r?.condition === 'shore') {
      const shore = new Set(
        this.near(b).filter(d=>this.s.frontier?.vision.live(d)!==false)
          .flatMap((d) => this.shores(b, d)).filter(p=>this.s.frontier?.vision.live(p)!==false)
          .map((c) => index(this.world, c))
      )
      if (!shore.size) return '需要領地內可站立的魚群岸邊'
      const queue = [b.entrances[0]],
        seen = new Set(blocked)
      for (const p of queue) {
        if (shore.has(index(this.world, p))) return ''
        for (const c of neighbors(this.world, p)) {
          const id = index(this.world, c)
          if (!seen.has(id) && this.s.frontier?.vision.live(c)!==false && Number.isFinite(this.s.jobs.policy.cost(p, c))) {
            seen.add(id)
            queue.push(c)
          }
        }
      }
      return '漁夫無法從入口走到岸邊'
    }
    return ''
  }
  private sources(p: Factory) {
    const b = p.site.building
    if (!this.local.has(b.id)) this.local.set(b.id, this.near(b, 12))
    return this.local.get(b.id)!.filter((d) => distance(d, b) <= p.site.range)
  }
  forget(id: number) {
    this.local.delete(id)
  }
  status(p: Factory) {
    const list = this.sources(p)
    if (!list.length) return '範圍內無可用資源'
    const mine = p.recipe.condition === 'vein'
    if (!list.some((d) => d.left >= amount(d))) return mine ? '礦藏耗盡' : '等待魚群再生'
    if (!list.some((d) => free(d) || d.claims.some((j) => p.site.jobs.has(j)))) return '資源已預約'
    if (!mine && !list.some((d) => this.shores(p.site.building, d).length)) return '岸邊受阻'
    return ''
  }
  shore(p: Factory) {
    return this.sources(p)
      .filter(free)
      .flatMap((d) => this.shores(p.site.building, d))
  }
  reserve(p: Factory, j: Job) {
    if (!['shore', 'vein'].includes(p.recipe.condition)) return true
    if (this.claims.has(j.id)) return false
    const node = this.sources(p).find((d) => free(d) && (d.kind !== 'fish' || distance(j.spot!, d) === 1))
    if (!node) return false
    node.claims.push(j.id)
    this.claims.set(j.id, node)
    return true
  }
  /** Ledger calls this only after validating all input and output capacities. */
  extract(p: Factory, j: Job) {
    const d = this.claims.get(j.id)
    if (
      !d ||
      !this.sources(p).includes(d) ||
      d.left < amount(d) ||
      !p.site.jobs.has(j.id) ||
      (d.kind === 'fish' && !this.shores(p.site.building, d).some((c) => !distance(c, j.spot!)))
    )
      return false
    d.left -= amount(d)
    d.extracted += amount(d)
    this.release(j)
    return true
  }
  audit() {
    const ids = new Set<number>(),
      taken: Partial<Record<Material, number>> = {}
    const sites = this.world.atlas?.sites
    if (sites && sites.length !== this.state.nodes.length) throw Error('資源節點數量異常')
    for (const [i, d] of this.state.nodes.entries()) {
      if (sites && (sites[i].kind !== d.kind || sites[i].id !== d.id)) throw Error('節點對照錯誤')
      if (
        ids.has(d.id) ||
        !inBounds(this.world, d) ||
        index(this.world, d) !== d.id ||
        d.left + d.extracted !== d.capacity + d.renewed ||
        d.capacity !== (sites ? sites[i].capacity : d.kind === 'fish' ? cfg.fishCapacity : cfg.veinBatches * amount(d)) ||
        d.radius !== (d.kind === 'fish' ? 1 : cfg.mineRange) ||
        (d.kind !== 'fish' &&
          d.known &&
          !this.state.surveys.some((o) => o.done && distance(d, o) <= cfg.probeRadius)) ||
        d.left > d.capacity ||
        amount(d) * d.claims.length > d.left ||
        d.extracted % amount(d) ||
        (d.kind === 'fish'
          ? this.world.tiles[d.id].terrain !== 'water' || !d.known || !d.next ||
            d.next > this.s.tick + cfg.fishTicks || d.next <= this.s.tick - this.s.tick % 20 ||
            d.renewed > Math.floor(this.s.tick / cfg.fishTicks)
          : d.renewed || d.next || (!d.known && (d.extracted || d.claims.length)))
      )
        throw Error('天然資源帳本異常')
      ids.add(d.id)
      taken[d.kind] = (taken[d.kind] ?? 0) + d.extracted
      for (const job of d.claims) {
        const j = this.s.jobs.all.get(job),
          t = j?.task
        const p = t?.kind === 'craft' && this.l.production.plants.get(t.buildingId)
        if (
          !p ||
          !this.sources(p).includes(d) ||
          !p.site.jobs.has(job) ||
          this.claims.get(job) !== d ||
          (d.kind === 'fish' && (!j?.spot || distance(j.spot, d) !== 1))
        )
          throw Error('天然資源預約異常')
      }
    }
    for (const k of ['fish', 'coal', 'ironOre', 'goldOre'] as const)
      if ((taken[k] ?? 0) !== this.l.ledger.processed[k]) throw Error('開採量與成品不符')
    ids.clear()
    for (const o of this.state.surveys) {
      const t = o.job ? this.s.jobs.all.get(o.job)?.task : undefined
      if (
        ids.has(o.id) ||
        o.id > this.state.serial ||
        (o.job && (o.done || t?.kind !== 'survey' || o.id !== t.order || distance(t.cell, o)))
      )
        throw Error('探勘工作異常')
      ids.add(o.id)
    }
    for (const j of this.s.jobs.all.values()) {
      const t = j.task
      if (t.kind === 'survey' && !this.state.surveys.some((o) => o.job === j.id)) throw Error('缺少探勘指令')
      if (t.kind === 'craft' && ['miner', 'fisher'].includes(t.role) && !this.claims.has(j.id))
        throw Error('缺少開採預約')
    }
  }
}
