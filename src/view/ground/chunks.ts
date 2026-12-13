import { Container, Rectangle, Sprite, Texture } from 'pixi.js'
import { DY, type Bounds, type Projection } from '../projection'
import { raster } from './raster'

const SIDE = 432
const MAX_CACHED = 48

export class Ground {
  rasterMs = 0
  chunks = 0
  readonly layer = new Container()
  private readonly cache = new Map<string, Sprite>()
  private readonly dirty = new Set<string>()
  pending = false
  constructor(private readonly map: Projection) {}

  invalidate(ids: readonly number[]) {
    // Include the previous height, interpolated lighting, edge texels and hall yard.
    for (const id of ids) {
      const x = this.map.centers[id].x, y = (this.map.world.tiles[id].row + 0.5) * DY
      for (let row = Math.floor((y - this.map.maxRise - 130) / SIDE); row <= Math.floor((y + 130) / SIDE); row++) {
        for (let col = Math.floor((x - 170) / SIDE); col <= Math.floor((x + 170) / SIDE); col++) {
          const key = col + ':' + row
          if (this.cache.has(key)) this.dirty.add(key)
        }
      }
    }
  }

  update({ left, top, right, bottom }: Bounds) {
    let budget = 1
    this.pending = false
    const visible = new Set<string>()
    for (let row = Math.floor(top / SIDE); row < Math.ceil(bottom / SIDE); row++) {
      for (let col = Math.floor(left / SIDE); col < Math.ceil(right / SIDE); col++) {
        const key = col + ':' + row
        visible.add(key)
        let sprite = this.cache.get(key)
        // Keep the previous raster visible while draining only visible dirty keys.
        if (sprite && this.dirty.has(key)) {
          if (budget > 0) {
            this.dirty.delete(key)
            sprite.destroy({ texture: true, textureSource: true })
            this.cache.delete(key)
            sprite = undefined
            budget--
          } else this.pending = true
        }
        if (!sprite) {
          const x = col * SIDE, y = row * SIDE
          // Sample a border texel outside each chunk to prevent filtering seams.
          const start = performance.now()
          const canvas = raster(this.map, { x: x - 1, y: y - 1 }, SIDE + 2)
          this.rasterMs += performance.now() - start
          this.chunks++
          const source = Texture.from(canvas, true).source
          sprite = new Sprite(new Texture({ source, frame: new Rectangle(1, 1, SIDE, SIDE) }))
          sprite.position.set(x, y)
        } else this.cache.delete(key)
        this.cache.set(key, sprite)
        if (!sprite.parent) this.layer.addChild(sprite)
      }
    }
    for (const [key, sprite] of this.cache) {
      if (visible.has(key)) continue
      sprite.removeFromParent()
      if (this.cache.size > MAX_CACHED) {
        sprite.destroy({ texture: true, textureSource: true })
        this.cache.delete(key)
        this.dirty.delete(key)
      }
    }
  }

  destroy() {
    for (const sprite of this.cache.values()) sprite.destroy({ texture: true, textureSource: true })
    this.cache.clear()
    this.dirty.clear()
  }
}
