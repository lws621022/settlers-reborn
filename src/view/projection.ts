import { clamp } from '../core/random'
import { index, neighbor, planar, type Cell, type Point } from '../world/hex'
import { tileAt, type Tile, type World } from '../world/model'

export const DX = 54, DY = 27, LIFT = 3.3
export const project = (t: Tile): Point => ({
  x: (planar(t).x + 0.5) * DX, y: (t.row + 0.5) * DY - t.height * LIFT,
})

export interface Bounds { left: number; top: number; right: number; bottom: number }

export class Projection {
  readonly centers: Point[]
  readonly width: number
  readonly height: number
  maxRise: number
  constructor(readonly world: World, readonly vision?:import('../simulation/territory/vision').VisionSystem, readonly colors?:readonly number[]) {
    this.width = world.width * DX
    this.height = world.height * DY
    this.centers = world.tiles.map(project)
    this.maxRise = world.tiles.reduce((m, t) => Math.max(m, t.height * LIFT), 0)
  }

  center(p: Cell) { return this.centers[index(this.world, p)] }

  refresh(ids: readonly number[]) {
    for (const id of ids) {
      const t = this.world.tiles[id]
      this.centers[id] = project(t)
      // A conservative high-water mark avoids rescanning all tiles on a cut.
      this.maxRise = Math.max(this.maxRise, t.height * LIFT)
    }
  }

  // A vertex is the centroid of the three neighbouring projected points.
  // Both adjacent tiles therefore always use the same shared edge.
  corners(tile: Tile): Point[] {
    const origin = this.center(tile)
    const ring = Array.from({ length: 6 }, (_, i) => {
      const n = neighbor(tile, i)
      return tileAt(this.world, n) ? this.center(n) : project({ ...tile, ...n })
    })
    return ring.map((p, i) => {
      const prev = ring[(i + 5) % 6]
      return { x: (origin.x + prev.x + p.x) / 3, y: (origin.y + prev.y + p.y) / 3 }
    })
  }

  *visible(bounds: Bounds, padding = 0) {
    const first = Math.max(0, Math.floor((bounds.top - padding) / DY) - 1)
    const last = Math.min(this.world.height - 1, Math.ceil((bounds.bottom + padding + this.maxRise) / DY))
    const left = Math.max(0, Math.floor((bounds.left - padding) / DX) - 1)
    const right = Math.min(this.world.width - 1, Math.ceil((bounds.right + padding) / DX))
    for (let row = first; row <= last; row++) {
      for (let col = left; col <= right; col++) yield this.world.tiles[row * this.world.width + col]
    }
  }

  pick(p: Point): Tile {
    const bounds = { left: p.x, right: p.x, top: p.y, bottom: p.y }
    for (const tile of this.visible(bounds, DY)) {
      const corners = this.corners(tile)
      if (corners.every((a, i) => {
        const b = corners[(i + 1) % 6]
        return (b.x - a.x) * (p.y - a.y) >= (b.y - a.y) * (p.x - a.x) - 1e-6
      })) return tile
    }
    const row = clamp(Math.round(p.y / DY - 0.5), 0, this.world.height - 1)
    const col = clamp(Math.floor(p.x / DX - (row & 1) / 2), 0, this.world.width - 1)
    return this.world.tiles[row * this.world.width + col]
  }
}
