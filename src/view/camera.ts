import { clamp } from '../core/random'
import type { Point, Size } from '../world/hex'
import type { Bounds } from './projection'

export class Camera {
  x = 0
  y = 0
  zoom = 1
  revision = 0
  constructor(readonly map: Size, public viewport: Size) {}

  get minZoom() {
    return Math.max(0.52, this.viewport.width / this.map.width, this.viewport.height / this.map.height)
  }

  get bounds(): Bounds {
    const w = this.viewport.width / (2 * this.zoom), h = this.viewport.height / (2 * this.zoom)
    return { left: this.x - w, right: this.x + w, top: this.y - h, bottom: this.y + h }
  }

  worldAt(p: Point): Point {
    const { left, top } = this.bounds
    return { x: left + p.x / this.zoom, y: top + p.y / this.zoom }
  }

  move(x: number, y: number) {
    const dx = this.viewport.width / (2 * this.zoom), dy = this.viewport.height / (2 * this.zoom)
    this.x = clamp(x, dx, this.map.width - dx)
    this.y = clamp(y, dy, this.map.height - dy)
    this.revision++
  }

  resize(size: Size) {
    this.viewport = size
    this.zoom = Math.max(this.minZoom, this.zoom)
    this.move(this.x, this.y)
  }

  zoomTo(value: number, focus?: Point) {
    const anchor = focus ? this.worldAt(focus) : this
    const ratio = this.zoom / clamp(value, this.minZoom, Math.max(2.1, this.minZoom))
    this.zoom /= ratio
    this.move(anchor.x + (this.x - anchor.x) * ratio, anchor.y + (this.y - anchor.y) * ratio)
  }
}
