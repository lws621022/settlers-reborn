import { loadMap, ref } from '../../core/records'
import config from '../../data/economy.json'
import defs from '../../data/buildings.json'
import { distance, index, neighbors } from '../../world/hex'
import type { Logistics } from '../logistics/system'
import type { Job } from '../workers/jobs'
import type { Worker, Profession } from '../workers/model'
import { roles, toolFor } from './recipes'

type Census = Record<Profession, number>
const census = () => Object.fromEntries(roles.map((k) => [k, 0])) as Census

/** Each completed home has a finite grant. Demolition revokes only unclaimed places. */
export class Population {
  readonly homes = new Map<number, { remaining: number; next: number }>()
  readonly targets = census()
  private readonly manual = new Set<Profession>()
  private readonly queued = new Map<Profession, number>()
  private readonly transferring = new Map<number, Worker>()
  private readonly retry = new Map<number, number>()
  readonly shortageSampleTicks = census()
  private serial = 0
  readonly initial: number
  added = 0
  removed = 0
  checks = 0
  errors = 0
  private get s() {
    return this.l.s
  }

  constructor(private l: Logistics) {
    this.initial = this.s.workers.filter(w=>w.owner===this.s.owner).length
    for (const w of this.s.workers) {
      if(w.owner!==this.s.owner)continue
      this.serial = Math.max(w.id, this.serial)
      if (w.profession !== 'general') this.targets[w.profession]++
    }
    this.verify()
  }

  checkpoint() {
    return { serial:this.serial,initial:this.initial,added:this.added,removed:this.removed,
      targets:this.targets,shortageSampleTicks:this.shortageSampleTicks,manual:[...this.manual],queued:[...this.queued],
      homes:[...this.homes],retry:[...this.retry],transferring:[...this.transferring].map(([id,w])=>[id,w.id] as const) }
  }

  resume(data:ReturnType<Population['checkpoint']>,workers:Map<number,Worker>) {
    const {homes,retry,manual,queued,transferring,...state}=data
    Object.assign(this,state)
    loadMap(this.homes,homes)
    loadMap(this.retry,retry)
    loadMap(this.queued,queued)
    for(const r of manual) this.manual.add(r)
    for(const [id,w] of transferring) this.transferring.set(id,ref(workers,w))
  }

  counts() {
    const result = census()
    for (const w of this.s.workers) if(w.owner===this.s.owner&&!w.weapon)result[w.profession]++
    return result
  }

  get remaining() {
    let n = 0
    for (const h of this.homes.values()) n += h.remaining
    return n
  }

  pending(role: Profession) {
    return this.queued.has(role)
  }

  target(role: Profession, n: number) {
    if (roles.includes(role) && Number.isSafeInteger(n) && n >= 0 && n <= this.s.config.maxCount)
      this.queued.set(role, n)
  }

  places(role: Profession) {
    const kind = config.roles[role].building
    if (!kind) return Infinity
    return [...this.l.construction.sites.values()].filter(
      (a) => a.state === 'Completed' && (role==='miner' ? a.building.kind.endsWith('Mine') : role==='smelter' ? a.building.kind.endsWith('Works') : a.building.kind === kind)
    ).length
  }

  changed() {
    const sites = this.l.construction.sites
    for (const id of this.homes.keys()) if (!sites.has(id)) this.homes.delete(id)
    for (const [id, a] of sites) {
      const capacity = defs[a.building.kind].housing
      if (a.state === 'Completed' && capacity && !this.homes.has(id)) {
        this.homes.set(id, { remaining: capacity, next: this.s.tick + config.moveInTicks })
      }
    }
    for (const role of roles)
      if (!this.manual.has(role) && config.roles[role].building) this.targets[role] = this.places(role)
  }

  shortage(role: Profession, count = this.counts()[role]) {
    const tool = toolFor(role)
    return tool
      ? Math.max(
          0,
          this.targets[role] - count - this.l.stores.reduce((n, b) => n + (b.active ? b.free(tool) : 0), 0)
        )
      : 0
  }

  update() {
    for (const [role, n] of this.queued) {
      this.manual.add(role)
      this.targets[role] = n
    }
    this.queued.clear()
    const { tick, changes, traffic, jobs } = this.s,
      { world } = changes
    if (tick % 20 === 0) {
      const counts = this.counts()
      for (const r of roles) if (this.shortage(r, counts[r])) this.shortageSampleTicks[r] += 20
    }
    for (const [id, h] of this.homes) {
      if (!h.remaining || tick < h.next) continue
      const b = this.l.construction.sites.get(id)!.building
      const door = b.entrances[0]
      h.next = tick + 10
      if (!jobs.policy.canStand(door)) continue
      const radius = config.homeRadius[b.kind as keyof typeof config.homeRadius] ?? 1
      const cells = [door],
        visited = new Set([index(world, door)])
      for (const p of cells) {
        if (distance(door, p) >= radius) continue
        for (const q of neighbors(world, p)) {
          const key = index(world, q)
          if (visited.has(key) || !Number.isFinite(jobs.policy.cost(p, q)) || world.tiles[key].owner !== b.owner)
            continue
          visited.add(key)
          cells.push(q)
        }
      }
      // Fill the existing doorstep first. Larger homes have a walkable courtyard as well.
      const spot = [
        ...cells.filter((p) => distance(door, p) === 1),
        door,
        ...cells.filter((p) => distance(door, p) > 1),
      ].find((p) => {
        const key = index(world, p)
        return (
          traffic.free(p) &&
          !changes.fields.has(key) &&
          !world.goods.has(key) &&
          !jobs.spots.has(key) &&
          world.tiles[key].owner === b.owner
        )
      })
      if (!spot || !this.s.admit(this.serial + 1, b.owner, spot)) continue
      this.added++
      this.serial++
      h.remaining--
      h.next = tick + config.moveInTicks
      this.verify()
    }
  }

  /** Reserve a fitting-room work spot, not the shipping gate. Tools change hands on arrival only. */
  dispatch(free: Worker[]) {
    if (this.transferring.size || !free.length) return
    const count = this.counts(),
      {
        tick,
        jobs,
        changes: { world },
      } = this.s
    const eligible = free.filter((w) => !w.cargo && !w.next && !w.requestId && tick >= (this.retry.get(w.id) ?? 0))
    const candidates = roles.filter((r) => r !== 'general' && count[r] > this.targets[r])
    const deficits = roles.filter((r) => r !== 'general' && count[r] < this.targets[r] && this.places(r) > 0)
    for (const from of [...candidates, 'general'] as Profession[]) {
      if (from === 'general' && count.general <= this.targets.general) break
      const ws = eligible.filter((w) => w.profession === from)
      if (!ws.length) continue
      for (const role of (from === 'general' ? deficits : ['general']) as Profession[]) {
        const tool = toolFor(role)
        if (!tool && !ws[0].tool) {
          ws[0].profession = role
          this.l.production.staff()
          return
        }
        for (const store of this.l.stores) {
          if (!store.active || (tool ? !store.free(tool) : !store.available)) continue
          const b = store.building
          const w = ws
            .filter((v) => v.owner === b.owner)
            .sort((x, y) => distance(x.cell, b) - distance(y.cell, b))[0]
          if (!w) continue
          const cell = b.footprint
            .flatMap((p) => neighbors(world, p))
            .filter(
              (p) =>
                !this.l.entrance(p) &&
                jobs.policy.canStand(p) &&
                !jobs.spots.has(index(world, p)) &&
                !world.goods.has(index(world, p))
            )
            .sort((x, y) => distance(w.cell, x) - distance(w.cell, y))[0]
          if (!cell) continue
          const job = jobs.add({ kind: 'transfer', role, cell, buildingId: b.id }, tick, 7, w.owner)
          if (jobs.claim(job, w, tick)) {
            this.transferring.set(job.id, w)
            return
          }
          jobs.close(job, 'cancelled')
        }
      }
    }
  }

  finish(w: Worker, j: Job) {
    const t = j.task
    if (
      t.kind !== 'transfer' ||
      this.transferring.get(j.id) !== w ||
      w.jobId !== j.id ||
      w.state !== 'Working' ||
      w.cargo ||
      this.l.shipping.get(w) ||
      distance(w.cell, t.cell)
    )
      return false
    const b = this.l.stores.find((p) => p.active && p.building.id === t.buildingId && p.owner === w.owner)
    const count = this.counts(),
      tool = toolFor(t.role)
    if (
      !b ||
      count[w.profession] <= this.targets[w.profession] ||
      !this.places(t.role) ||
      (t.role !== 'general' && count[t.role] >= this.targets[t.role])
    )
      return false
    if ((tool && b.free(tool) < 1) || (w.tool && b.available < 1)) return false
    if (w.tool) b.stock[w.tool]++
    if (tool) b.stock[tool]--
    w.tool = tool
    w.profession = t.role
    this.transferring.delete(j.id)
    this.l.production.staff()
    this.l.ledger.verify()
    return true
  }

  release(job: Job, reason: string) {
    const w = this.transferring.get(job.id)
    if (!w) return
    this.transferring.delete(job.id)
    if (reason !== 'completed') this.retry.set(w.id, this.s.tick + config.transferRetry)
  }

  lost(id:number){this.retry.delete(id);this.removed++;this.verify()}

  verify(observe=true) {
    if (observe) this.checks++
    const workers = this.s.workers
    if (
      this.initial + this.added - this.removed !== workers.filter(w=>w.owner===this.s.owner).length ||
      new Set(workers.map((w) => w.id)).size !== workers.length ||
      workers.some(
        (w) =>
          w.tool !== toolFor(w.profession) ||
          this.s.traffic.occupants.get(index(this.s.changes.world, w.cell)) !== w
      )
    ) {
      if (observe) this.errors++
      throw Error('Resident or tool mismatch')
    }
  }
  destroy() {
    this.transferring.clear()
    this.homes.clear()
    this.queued.clear()
  }
}
