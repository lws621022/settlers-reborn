import { loadMap, pick, ref } from '../../core/records'
import defs from '../../data/buildings.json'
import rules from '../../data/logistics.json'
import { distance, index, neighbors, type Cell } from '../../world/hex'
import type { Material, Resource } from '../../world/model'
import type { WorkerSystem } from '../workers/system'
import type { Worker } from '../workers/model'
import type { Job } from '../workers/jobs'
import type { Ledger } from './inventory'

export class Harvest {
  private readonly nodes = new Map<number, Resource>()
  private readonly reserved = new Map<number, number>()
  private readonly retry = new Map<number, number>()
  private readonly stop: () => void
  completed = 0
  failed = 0
  cancelled = 0

  constructor(private s: WorkerSystem, private ledger: Ledger) {
    const { world } = s.changes
    const refresh = (id: number) => {
      const r = world.resources.get(id)
      if (r && !r.growth && world.tiles[id].owner === s.owner && r.kind !== 'ore') this.nodes.set(id, r)
      else this.nodes.delete(id)
    }
    for (const id of world.resources.keys()) refresh(id)
    this.stop = s.changes.subscribe(({ kind, ids }) => {
      if (kind === 'owner' || kind === 'resource' || kind === 'terrain') for (const id of ids) refresh(id)
    })
  }

  checkpoint() {
    return {...pick(this,'completed','cancelled','failed'),reserved:[...this.reserved],
      retry:[...this.retry],nodes:[...this.nodes.keys()]}
  }

  resume({reserved,retry,nodes,...stats}:ReturnType<Harvest['checkpoint']>) {
    Object.assign(this,stats)
    loadMap(this.reserved,reserved)
    loadMap(this.retry,retry)
    // Map iteration order decides which free worker receives each node.
    if(nodes.length!==this.nodes.size) throw Error('採集索引不完整')
    loadMap(this.nodes,nodes.map(id=>[id,ref(this.nodes,id)] as const))
  }

  dispatch(free: Worker[]) {
    const { tick, jobs, finder, changes: { world } } = this.s
    const carrier = finder.policy('carrier')
    const used = new Set<number>()
    const bases = [...(this.s.logistics?.construction.sites.values() ?? [])].filter(a => a.state === 'Completed' && a.range)
    for (const [id, node] of this.nodes) {
      let baseId: number | undefined
      if (bases.length) {
        const hubs = bases.filter(a => defs[a.building.kind].production === node.kind && a.building.owner === world.tiles[id].owner)
        baseId = hubs.find(a => distance(node, a.building) <= a.range)?.building.id
        if (hubs.length && !baseId) continue
      }
      const material = node.kind === 'tree' ? 'log' : 'stone'
      const spec = rules.materials[material]
      const owner = world.tiles[id].owner!
      if (node.amount < spec.yield || this.reserved.has(id) || tick < (this.retry.get(id) ?? 0)) continue
      const eligible = free.filter(w => !w.jobId && !used.has(w.id) && w.profession === spec.profession && w.owner === owner)
      if (!eligible.length) continue
      const worker = eligible.sort((a, b) => distance(a.cell, node) - distance(b.cell, node) || a.lastJob - b.lastJob)[0]
      const spot = jobs.policy.goals({ resource: node })
        .filter(p => world.tiles[index(world, p)].owner === owner && !jobs.spots.has(index(world, p))
          && carrier.canStand(p) && !world.goods.has(index(world, p)))
        .sort((a, b) => distance(worker.cell, a) - distance(worker.cell, b))[0]
      if (!spot) continue
      const job = jobs.add({ kind: 'harvest', node, cell: spot, material, baseId }, tick, 1, owner)
      if (jobs.claim(job, worker, tick)) {
        this.reserved.set(id, job.id)
        used.add(worker.id)
      } else jobs.close(job, 'cancelled')
    }
  }

  private position(w: Worker, material: Material) {
    const { changes, finder } = this.s, { world } = changes
    const canDrop = (p: Cell) => world.tiles[index(world, p)].owner === w.owner
      && !this.s.frontier?.clearance.held.has(index(world,p))
      && finder.policy('carrier').canStand(p)
      && !world.buildings.some(b => b.entrances.some(e => !distance(e, p)))
      && changes.canStore(p, material, w.owner, rules.materials[material].yield)
    const nearby = [...neighbors(world, w.cell), w.cell].filter(canDrop)
    return nearby.find(p => world.goods.has(index(world, p))) ?? nearby[0]
  }

  finish(w: Worker, job: Job) {
    const task = job.task
    if (task.kind !== 'harvest') return false
    const { changes } = this.s
    const { world } = changes, id = index(world, task.node)
    const node = world.resources.get(id)
    if (!node || this.reserved.get(id) !== job.id || node.kind !== rules.materials[task.material].source
      || world.tiles[id].owner !== w.owner || world.tiles[index(world, w.cell)].owner !== w.owner
      || distance(w.cell, task.node) !== 1) return false
    const drop = this.position(w, task.material)
    if (!drop) return 'wait'
    const before = node.amount
    return changes.harvest(task.node, drop, task.material, w.owner, amount => {
      this.ledger.extracted[task.material] += before - node.amount
      this.ledger.produced[task.material] += amount
      this.ledger.verify()
    })
  }

  release(job: Job, reason: 'completed' | 'cancelled' | 'failed') {
    if (job.task.kind !== 'harvest') return
    const id = index(this.s.changes.world, job.task.node)
    if (this.reserved.get(id) !== job.id) return
    this[reason]++
    this.reserved.delete(id)
    if (reason !== 'completed') this.retry.set(id, this.s.tick + rules.retryTicks)
    this.ledger.verify()
  }

  destroy() { this.stop(); this.nodes.clear(); this.reserved.clear(); this.retry.clear() }
}
