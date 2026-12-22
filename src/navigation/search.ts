import { distance, inBounds, index, neighbor, type Cell } from '../world/hex'
import type { World } from '../world/model'
import type { MovementPolicy } from './policy'
import { Frontier } from './heap'

export interface Path {
  readonly cells: readonly Cell[]
  readonly cost: number
}
export interface SearchResult { path: Path | null; expanded: number }

/** Shared topology, generated once. -1 is an edge of the map. */
export function topology(world: World) {
  const links = new Int32Array(world.tiles.length * 6).fill(-1)
  for (const t of world.tiles) {
    const base = index(world, t) * 6
    for (let d = 0; d < 6; d++) {
      const n = neighbor(t, d)
      if (inBounds(world, n)) links[base + d] = index(world, n)
    }
  }
  return links
}

/** Per-profile directed costs. Changes affect both entry and exit edges. */
export class Costs {
  readonly weights: Float64Array
  // Regional maps can have 1,572,864 directed edges. Compute the six exits of
  // a cell only when a search expands it, and share them across searches.
  private readonly ready?: Uint8Array
  constructor(readonly policy: MovementPolicy, readonly links: Int32Array) {
    this.weights = new Float64Array(links.length)
    if (policy.changes.world.atlas) this.ready = new Uint8Array(links.length / 6)
    else for (let edge = 0; edge < links.length; edge++) this.recompute(edge)
  }

  prepare(id: number) {
    if (!this.ready || this.ready[id]) return
    for (let d = 0; d < 6; d++) this.recompute(id * 6 + d)
    this.ready[id] = 1
  }

  refresh(ids: readonly number[]) {
    for (const id of ids) {
      if (this.ready) this.ready[id] = 0
      for (let d = 0; d < 6; d++) {
        const edge = 6 * id + d, other = this.links[edge]
        if (other < 0) continue
        if (this.ready) {
          this.ready[other] = 0
          continue
        }
        this.recompute(edge)
        this.recompute(other * 6 + (d + 3) % 6)
      }
    }
  }

  private recompute(edge: number) {
    const { tiles } = this.policy.changes.world
    const to = this.links[edge]
    this.weights[edge] = to < 0 ? Infinity : this.policy.cost(tiles[Math.floor(edge / 6)], tiles[to])
  }
}

export function lowerBound(p: Cell, goals: readonly Cell[], minimum: number) {
  let steps = Infinity
  for (const goal of goals) steps = Math.min(steps, distance(p, goal))
  return steps * minimum
}

/** Scratch arrays are reused. Only cells stamped by this search have valid costs. */
export class Search {
  private open = new Frontier()
  private readonly best: Float64Array
  private readonly previous: Int32Array
  private readonly seen: Uint32Array
  private epoch = 0

  constructor(private readonly world: World) {
    this.best = new Float64Array(world.tiles.length)
    this.previous = new Int32Array(world.tiles.length)
    this.seen = new Uint32Array(world.tiles.length)
  }

  run(costs: Costs, start: number, goals: readonly Cell[]): SearchResult {
    const { tiles } = this.world
    const minimum = costs.policy.minimum
    if (++this.epoch > 0xffffffff) {
      this.epoch = 1
      this.seen.fill(0)
    }
    this.open.clear()
    this.seen[start] = this.epoch
    this.best[start] = 0
    this.open.push({ id: start, g: 0, f: lowerBound(tiles[start], goals, minimum) })
    let expanded = 0
    while (this.open.size) {
      const { id, g, f } = this.open.pop()
      if (g !== this.best[id]) continue
      // h = 0 exactly at any of the acceptable destinations (minimum > 0).
      if (f === g) {
        const cells: Cell[] = []
        for (let step = id; ; step = this.previous[step]) {
          const { col, row } = tiles[step]
          cells.push(Object.freeze({ col, row }))
          if (step === start) break
        }
        return { expanded, path: Object.freeze({ cells: Object.freeze(cells.reverse()), cost: g }) }
      }
      expanded++
      costs.prepare(id)
      for (let edge = id * 6; edge < id * 6 + 6; edge++) {
        const next = costs.links[edge], value = g + costs.weights[edge]
        if (!Number.isFinite(value) || (this.seen[next] === this.epoch && value >= this.best[next])) continue
        this.previous[next] = id
        this.best[next] = value
        this.seen[next] = this.epoch
        this.open.push({ id: next, g: value, f: value + lowerBound(tiles[next], goals, minimum) })
      }
    }
    return { expanded, path: null }
  }
}
