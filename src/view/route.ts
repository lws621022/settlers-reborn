import { Container, Graphics } from 'pixi.js'
import type { Cell } from '../world/hex'
import type { MovementPolicy } from '../navigation/policy'
import type { Projection } from './projection'
import type { Camera } from './camera'

/** Diagnostic geometry only. The moving bead has no occupancy or game state. */
export class RouteOverlay {
  readonly root = new Container()
  private readonly blocks = new Graphics()
  private readonly line = new Graphics()
  private readonly bead = new Graphics()
  private cells: readonly Cell[] = []
  private phase = 0
  private region = ''
  private readonly animate = !matchMedia('(prefers-reduced-motion: reduce)').matches

  constructor(private readonly map: Projection) {
    this.root.addChild(this.blocks, this.line, this.bead)
    this.bead.circle(0, 0, 7).fill(0x493416).circle(0, 0, 5.2).fill(0xffbf3b)
      .circle(-1, -1, 3).fill(0xfff6c9)
    this.bead.visible = false
  }

  invalidate() { this.region = '' }

  draw(start?: Cell, end?: Cell, cells: readonly Cell[] = []) {
    this.cells = cells
    this.phase = 0
    this.bead.visible = false
    const line = this.line.clear()
    const points = cells.map(c => this.map.center(c))
    if (points.length > 1) {
      for (const [width, color] of [[8, 0x49321d], [4.5, 0xfbc153], [1.4, 0xfff8b7]]) {
        line.moveTo(points[0].x, points[0].y)
        for (const p of points.slice(1)) line.lineTo(p.x, p.y)
        line.stroke({ color, width, join: 'round', cap: 'round' })
      }
      for (const p of points.slice(1, -1)) {
        line.circle(p.x, p.y, 4).fill(0xffeb91).stroke({ width: 1.4, color: 0x64430f })
      }
    }
    const pin = (cell: Cell, color: number, radius: number) => {
      const { x, y } = this.map.center(cell)
      line.circle(x, y, radius + 2).fill(0x30251c)
        .circle(x, y, radius).fill(color).stroke({ width: 2, color: 0xffedb6 })
        .circle(x, y, radius / 3).fill(0xfff5cd)
    }
    if (start) pin(start, 0x168775, 11)
    if (end) pin(end, 0xc84b3c, start && start.col === end.col && start.row === end.row ? 6 : 11)
    const last = cells.at(-1)
    if (last && end && (last.col !== end.col || last.row !== end.row)) pin(last, 0xa26e23, 8)
  }

  update(camera: Camera, policy: MovementPolicy, blocked: boolean, seconds: number) {
    const { left, right, top, bottom } = camera.bounds
    const region = [left, right, top, bottom].map(n => Math.floor(n / 64)).join(',')
    this.blocks.visible = blocked
    if (blocked && this.region !== region) {
      this.region = region
      this.blocks.clear()
      for (const t of this.map.visible(camera.bounds, 110)) {
        if (policy.canStand(t)) continue
        const p = this.map.center(t)
        this.blocks.poly(this.map.corners(t).flatMap(c => [c.x, c.y]))
          .fill({ color: 0x851d14, alpha: 0.32 })
        this.blocks.moveTo(p.x - 4, p.y - 3).lineTo(p.x + 4, p.y + 3)
          .moveTo(p.x - 4, p.y + 3).lineTo(p.x + 4, p.y - 3)
          .stroke({ color: 0xffd6a7, alpha: 0.75, width: 1.8 })
      }
    }
    const n = this.cells.length - 1
    if (n < 1 || !this.animate) return
    this.phase = (this.phase + seconds * 2.5) % (n + 1)
    this.bead.visible = this.phase < n
    if (!this.bead.visible) return
    const k = Math.floor(this.phase), t = this.phase - k
    const a = this.map.center(this.cells[k]), b = this.map.center(this.cells[k + 1])
    this.bead.position.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
  }
}
