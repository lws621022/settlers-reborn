import { loadMap } from '../core/records'
import { cacheEntries } from '../data/navigation.json'
import { distance, index, type Cell } from '../world/hex'
import type { Change, WorldChanges } from '../world/changes'
import { MovementPolicy, type Destination, type Profile } from './policy'
import { Costs, lowerBound, Search, topology, type Path, type SearchResult } from './search'

export interface Request {
  start: Cell
  target: Destination
  profile?: Profile
}

export interface Result extends SearchResult {
  status: 'ok' | 'blocked-start' | 'blocked-goal' | 'unreachable'
  hit: boolean
  revision: number
}

interface Entry {
  start: Cell
  goals: Cell[]
  minimum: number
  path: Path | null
}

export function affectsRoutes(kind: Change['kind']) {
  return kind !== 'goods' && kind !== 'owner' && kind !== 'appearance'
}

/** One bounded LRU and search workspace per world. No global cross-seed cache. */
export class Pathfinder {
  private readonly links
  private readonly search
  private readonly profiles = new Map<Profile, Costs>()
  private readonly cache = new Map<string, Entry>()
  private readonly unsubscribe: () => void

  constructor(readonly changes: WorldChanges, private readonly capacity = cacheEntries) {
    this.links = topology(changes.world)
    this.search = new Search(changes.world)
    this.unsubscribe = changes.subscribe(change => this.refresh(change))
  }

  private graph(profile: Profile) {
    let costs = this.profiles.get(profile)
    if (!costs) {
      costs = new Costs(new MovementPolicy(this.changes, profile), this.links)
      this.profiles.set(profile, costs)
    }
    return costs
  }

  policy(profile: Profile = 'walker') { return this.graph(profile).policy }

  private refresh({ kind, ids }: Change) {
    if (!affectsRoutes(kind)) return
    for (const costs of this.profiles.values()) costs.refresh(ids)
    const { tiles } = this.changes.world
    // A new or cheaper route must use a changed vertex. Outside this lower-
    // bound region even a newly opened shortcut cannot tie the old route.
    for (const [key, { start, goals, minimum, path }] of this.cache) {
      if (!path || ids.some(i =>
        distance(start, tiles[i]) * minimum + lowerBound(tiles[i], goals, minimum) <= path.cost
      )) this.cache.delete(key)
    }
  }

  find({ start, target, profile = 'walker' }: Request): Result {
    const graph = this.graph(profile), { world, revision } = this.changes
    const invalid = { revision, path: null, expanded: 0, hit: false }
    if (!graph.policy.canStand(start)) return { ...invalid, status: 'blocked-start' }
    const goals = graph.policy.goals(target)
    if (!goals.length) return { ...invalid, status: 'blocked-goal' }
    const from = index(world, start)
    const goalIds = goals.map(p => index(world, p))
    const key = profile + ':' + from + ':' + goalIds.join(',')
    const cached = this.cache.get(key)
    if (cached) {
      this.cache.delete(key)
      this.cache.set(key, cached)
      return { revision, path: cached.path, hit: true, expanded: 0, status: cached.path ? 'ok' : 'unreachable' }
    }
    const { path, expanded } = this.search.run(graph, from, goals)
    if (this.capacity > 0) {
      if (this.cache.size >= this.capacity) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(key, { start: world.tiles[from], goals: goalIds.map(i => world.tiles[i]),
        minimum: graph.policy.minimum, path })
    }
    return { revision, path, expanded, hit: false, status: path ? 'ok' : 'unreachable' }
  }

  destroy() {
    this.unsubscribe()
    this.cache.clear()
    this.profiles.clear()
  }
}

/** FIFO dispatch budget in requests. Resolve against current occupancy, not enqueue time. */
export class PathQueue {
  private readonly pending = new Map<number, Request>()
  private serial = 0
  constructor(private readonly finder: Pathfinder) {}

  checkpoint() { return {serial:this.serial, fifo:[...this.pending]} }

  resume(data:ReturnType<PathQueue['checkpoint']>) {
    this.serial=data.serial
    loadMap(this.pending,data.fifo)
  }

  enqueue(request: Request) {
    this.pending.set(++this.serial, structuredClone(request))
    return this.serial
  }
  cancel(id: number) { return this.pending.delete(id) }
  get size() { return this.pending.size }

  process(limit: number) {
    const results = new Map<number, Result>()
    for (const [id, request] of this.pending) {
      if (results.size >= limit) break
      results.set(id, this.finder.find(request))
      this.pending.delete(id)
    }
    return results
  }
}
