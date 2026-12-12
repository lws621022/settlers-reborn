import { Container, Graphics } from 'pixi.js'
import { index } from '../world/hex'
import type { Tile } from '../world/model'
import type { Change } from '../world/changes'
import type { Textures } from './art'
import { Ground } from './ground/chunks'
import { drawTerritory } from './territory'
import type { Camera } from './camera'
import type { Projection } from './projection'
import { Scenery } from './objects'
import { WorkerLayer } from './workers'

export class Scene {
  readonly root = new Container()
  readonly workers: WorkerLayer
  private readonly ground: Ground
  private readonly scenery: Scenery
  private border: ReturnType<typeof drawTerritory>
  private readonly claimed = new Set<number>()
  private readonly grid = new Graphics()
  private readonly hover = new Graphics()
  private selected = -1
  private region = ''
  private gridRegion = ''
  count = 0

  constructor(private readonly map: Projection, textures: Textures) {
    this.ground = new Ground(map)
    this.scenery = new Scenery(map, textures)
    this.scenery.layer.sortableChildren = true
    this.workers = new WorkerLayer(map, this.scenery.layer, textures.shadow)
    map.world.tiles.forEach((t, id) => { if (t.owner === 1) this.claimed.add(id) })
    this.border = drawTerritory(map, this.claimed)
    this.root.addChild(this.ground.layer, this.grid, this.border.line, this.workers.overlay, this.scenery.layer, this.hover)
  }

  invalidate({ kind, ids }: Change) {
    this.region = ''
    if (kind === 'terrain') {
      this.map.refresh(ids)
      this.gridRegion = ''
      this.selected = -2
    }
    if (kind === 'terrain' || kind === 'building') this.ground.invalidate(ids)
    if (kind === 'terrain' || kind === 'owner') {
      let affectsBorder = false
      for (const id of ids) {
        const owned = this.map.world.tiles[id].owner === 1
        if (owned || this.claimed.has(id)) affectsBorder = true
        if (owned) this.claimed.add(id)
        else this.claimed.delete(id)
      }
      if (affectsBorder) {
        this.border.line.destroy()
        this.border = drawTerritory(this.map, this.claimed)
        this.root.addChildAt(this.border.line, 2)
      }
    }
  }

  update(camera: Camera, showGrid: boolean, showTerritory: boolean) {
    const b = camera.bounds, z = camera.zoom
    this.root.scale.set(z)
    this.root.position.set(-b.left * z, -b.top * z)
    this.ground.update(b)
    const limits = this.border.line.getLocalBounds()
    this.border.line.visible = showTerritory && limits.maxX >= b.left && limits.minX <= b.right
      && limits.maxY >= b.top && limits.minY <= b.bottom
    this.grid.visible = showGrid
    // Reuse the sorted list while the camera remains inside the padded region.
    const region = [b.left, b.right, b.top, b.bottom].map(n => Math.floor(n / 64)).join(',')
    const padded = { left: b.left - 65, top: b.top - 65, right: b.right + 65, bottom: b.bottom + 65 }
    if (this.region !== region + showTerritory) {
      this.region = region + showTerritory
      this.count = this.scenery.update(padded, showTerritory ? this.border.flags : [])
    }
    if (showGrid && this.gridRegion !== region) {
      this.gridRegion = region
      this.grid.clear()
      for (const t of this.map.visible(padded, 30)) {
        const [a, b, c, d] = this.map.corners(t)
        this.grid.moveTo(a.x, a.y).lineTo(b.x, b.y).lineTo(c.x, c.y).lineTo(d.x, d.y)
      }
      this.grid.stroke({ color: 0xf9ffde, alpha: 0.42, width: 1.3 })
    }
  }

  highlight(tile?: Tile) {
    const id = tile ? index(this.map.world, tile) : -1
    if (id === this.selected) return
    this.selected = id
    this.hover.clear()
    if (!tile) return
    const points = this.map.corners(tile).flatMap(p => [p.x, p.y])
    this.hover.poly(points).fill({ color: 0xfff3a2, alpha: 0.28 })
      .stroke({ color: 0x533808, alpha: 0.55, width: 4 })
    this.hover.poly(points).stroke({ color: 0xfff5ba, width: 2.2 })
  }

  destroy() {
    this.ground.destroy()
    this.root.destroy({ children: true })
  }
}
