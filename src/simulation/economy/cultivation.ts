import { loadMap } from '../../core/records'
import cfg from '../../data/economy.json'
import { distance, index, neighbors, type Cell } from '../../world/hex'
import type { Field } from '../../world/model'
import type { Site } from '../construction/system'
import type { Logistics } from '../logistics/system'
import type { Job } from '../workers/jobs'
import type { Worker } from '../workers/model'
import { facing } from '../workers/traffic'

type Action = 'plant' | 'prepare' | 'sow' | 'reap'

export class Cultivation {
  readonly trees = new Map<number, { since: number; nursery: number }>()
  readonly claims = new Map<number, number>()
  readonly yields = { planted: 0, grown: 0, reaped: 0 }
  private readonly retry = new Map<number, number>()
  private get s() {
    return this.l.s
  }

  constructor(private l: Logistics) {}

  checkpoint() {
    return {trees:[...this.trees],claims:[...this.claims],yields:this.yields,retry:[...this.retry]}
  }

  resume(data:ReturnType<Cultivation['checkpoint']>) {
    loadMap(this.trees,data.trees)
    loadMap(this.claims,data.claims)
    loadMap(this.retry,data.retry)
    Object.assign(this.yields,data.yields)
  }

  update() {
    const { tick, changes } = this.s
    for (const [id, tree] of this.trees) {
      const r = changes.world.resources.get(id)
      if (!r?.growth) {
        this.trees.delete(id)
        continue
      }
      const age = tick - tree.since
      if (age >= cfg.tree.mature && changes.grow(r, 'mature', cfg.tree.amount)) {
        this.trees.delete(id)
        this.yields.grown++
        this.l.ledger.regenerated.log += cfg.tree.amount
      } else if (r.growth === 'seedling' && age >= cfg.tree.grow) changes.grow(r, 'young', cfg.tree.amount)
    }
    for (const f of changes.fields.values()) {
      if(!this.l.construction.sites.has(f.farm))continue
      const age = tick - f.since
      if (f.stage === 'sown' && age >= cfg.grain.grow) changes.setField(f, { ...f, stage: 'growing' })
      if (f.stage === 'growing' && age >= cfg.grain.mature) changes.setField(f, { ...f, stage: 'ripe' })
      if (f.stage === 'stubble' && age >= cfg.grain.rest)
        changes.setField(f, { ...f, stage: 'tilled', since: tick })
    }
  }

  private vacant(a: Site, p: Cell, tree: boolean) {
    const { changes, traffic, jobs, finder } = this.s,
      { world } = changes
    const id = index(world, p),
      t = world.tiles[id]
    if (
      !t ||
      !['grass', 'forest'].includes(t.terrain) ||
      t.owner !== a.building.owner ||
      distance(a.building, p) > a.range ||
      this.s.frontier?.clearance.held.has(id) ||
      world.goods.has(id) ||
      changes.fields.has(id) ||
      jobs.spots.has(id) ||
      !traffic.free(p) ||
      !finder.policy('carrier').canStand(p) ||
      world.buildings.some((b) => b.entrances.some((e) => distance(e, p) <= 1))
    )
      return false
    if (!tree) return true
    // A complete passable ring around the seedling preserves every local through route.
    const ring = neighbors(world, p)
    return (
      ring.length === 6 &&
      (['walker', 'carrier'] as const).every((profile) => {
        const policy = finder.policy(profile)
        return ring.every((n, i) => Number.isFinite(policy.cost(n, ring[(i + 1) % 6])))
      })
    )
  }

  private choose(a: Site, worker: Worker, tree: boolean): { plot: Cell; kind: Action } | undefined {
    const { changes } = this.s,
      { world } = changes,
      b = a.building
    if (tree) {
      if ([...this.trees.values()].filter((t) => t.nursery === b.id).length >= cfg.saplingLimit) return
    } else {
      const fields = [...changes.fields.values()].filter((f) => f.farm === b.id)
      for (const stage of ['ripe', 'tilled']) {
        const f = fields.find(
          (p) =>
            p.stage === stage &&
            !this.claims.has(index(world, p)) &&
            distance(b, p) <= a.range &&
            world.tiles[index(world, p)].owner === b.owner
        )
        if (f) return { plot: f, kind: stage === 'ripe' ? 'reap' : 'sow' }
      }
      if (fields.length >= cfg.plotLimit) return
    }
    const possible: Cell[] = []
    for (let y = Math.max(0, b.row - a.range); y <= Math.min(world.height - 1, b.row + a.range); y++) {
      for (let x = Math.max(0, b.col - a.range); x <= Math.min(world.width - 1, b.col + a.range); x++) {
        const p = { col: x, row: y }
        if (distance(b, p) <= a.range && !this.claims.has(index(world, p))) possible.push(p)
      }
    }
    const cost = (p: Cell) => distance(worker.cell, p) + (tree ? -2 : 1) * distance(b, p)
    const plot = possible.sort((x, y) => cost(x) - cost(y)).find((p) => this.vacant(a, p, tree))
    if (plot) return { plot, kind: tree ? 'plant' : 'prepare' }
  }

  dispatch(free: Worker[]) {
    const {
      jobs,
      tick,
      changes: { world },
    } = this.s
    for (const a of this.l.construction.sites.values()) {
      const b = a.building,
        tree = b.kind === 'nursery'
      if (
        a.state !== 'Completed' ||
        a.jobs.size ||
        a.paused ||
        (!tree && b.kind !== 'farm') ||
        tick < (this.retry.get(b.id) ?? 0)
      )
        continue
      const worker = free
        .filter((w) => !w.jobId && w.owner === b.owner && w.profession === (tree ? 'planter' : 'farmer'))
        .sort((x, y) => distance(x.cell, b) - distance(y.cell, b))[0]
      if (!worker) continue
      const choice = this.choose(a, worker, tree)
      this.retry.set(b.id, tick + 40)
      if (!choice) continue
      const { plot, kind } = choice
      const cell = neighbors(world, plot)
        .filter(
          (p) =>
            jobs.policy.canStand(p) &&
            !this.l.entrance(p) &&
            !jobs.spots.has(index(world, p)) &&
            world.tiles[index(world, p)].owner === b.owner
        )
        .sort((x, y) => distance(worker.cell, x) - distance(worker.cell, y))[0]
      if (!cell) continue
      const j = jobs.add({ kind, plot, cell, buildingId: b.id }, tick, 3 + a.priority, b.owner)
      if (jobs.claim(j, worker, tick)) {
        a.jobs.add(j.id)
        this.claims.set(index(world, plot), j.id)
      } else jobs.close(j, 'cancelled')
    }
  }

  arrive(w: Worker, j: Job) {
    const t = j.task
    if (!('plot' in t)) return
    w.delay = t.kind === 'plant' ? cfg.tree.plant : cfg.grain[t.kind]
    w.direction = facing(w.cell, t.plot)
  }

  finish(w: Worker, j: Job) {
    const t = j.task
    if (!('plot' in t)) return false
    const { tick, changes, finder } = this.s,
      { world } = changes
    const { plot, buildingId, kind } = t,
      id = index(world, plot)
    const a = this.l.construction.sites.get(buildingId)
    if (
      !a ||
      a.paused ||
      w.jobId !== j.id ||
      w.state !== 'Working' ||
      distance(w.cell, plot) !== 1 ||
      this.claims.get(id) !== j.id ||
      distance(a.building, plot) > a.range ||
      world.tiles[id].owner !== w.owner
    )
      return false
    if (kind === 'plant' || kind === 'prepare') {
      if (!this.vacant(a, plot, kind === 'plant')) return false
      if (kind === 'plant') {
        changes.grow(plot, 'seedling', cfg.tree.amount)
        this.trees.set(id, { since: tick, nursery: buildingId })
        this.yields.planted++
      } else {
        const f: Field = { ...plot, farm: buildingId, stage: 'tilled', crop: 'grain', fertility: 1, since: tick }
        changes.setField(plot, f)
      }
      return true
    }
    const f = changes.fields.get(id)
    if (!f || f.farm !== buildingId) return false
    if (kind === 'sow' && f.stage === 'tilled') {
      changes.setField(f, { ...f, stage: 'sown', since: tick })
      return true
    }
    if (kind !== 'reap' || f.stage !== 'ripe') return false
    const amount = cfg.grain.yield
    const spot = [w.cell, ...neighbors(world, w.cell)].find(
      (p) =>
        !this.l.entrance(p) &&
        finder.policy('carrier').canStand(p) &&
        world.tiles[index(world, p)].owner === w.owner &&
        !this.s.frontier?.clearance.held.has(index(world,p)) &&
        changes.canStore(p, 'grain', w.owner, amount)
    )
    if (!spot) return 'wait'
    return changes.refund([{ cell: spot, kind: 'grain', amount }], w.owner, () => {
      this.yields.reaped++
      this.l.ledger.extracted.grain += amount
      this.l.ledger.produced.grain += amount
      changes.setField(f, { ...f, stage: 'stubble', since: tick })
      this.l.ledger.verify()
    })
  }

  release(j: Job, reason: string) {
    if (!('plot' in j.task)) return
    this.claims.delete(index(this.s.changes.world, j.task.plot))
    if (reason === 'failed') this.retry.set(j.task.buildingId, this.s.tick + cfg.transferRetry)
  }
  remove(id: number) {
    const c = this.s.changes
    for (const f of c.fields.values()) if (f.farm === id) c.setField(f)
    this.retry.delete(id)
  }
  destroy() {
    this.trees.clear()
    this.claims.clear()
    this.retry.clear()
  }
}
