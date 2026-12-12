import type { Camera } from '../view/camera'
import type { Projection } from '../view/projection'
import type { Terrain } from '../world/model'
import { random } from '../core/random'
import { DX, DY } from '../view/projection'

const colors: Record<Terrain, number[]> = {
  water: [32, 116, 157], sand: [232, 204, 135], forest: [46, 100, 52],
  grass: [142, 176, 77], rock: [137, 129, 105], mountain: [182, 182, 172],
}

export class Minimap {
  private readonly base = document.createElement('canvas')
  constructor(private readonly canvas: HTMLCanvasElement, private readonly map: Projection) {
    const { world } = map
    this.base.width = canvas.width = 512
    this.base.height = canvas.height = 304
    const ctx = this.base.getContext('2d')!
    const w = canvas.width / world.width, h = canvas.height / world.height
    for (const t of world.tiles) {
      const [r, g, b] = colors[t.terrain]
      const v = (random(world.seed, t.col, t.row) - 0.5) * 30
      const shade = v + (t.terrain === 'mountain' ? (t.height - 9) * 11 : 0)
      const water = t.terrain === 'water' ? Math.max(-4, t.elevation) : 0
      ctx.fillStyle = 'rgb(' + (r + shade) + ',' + (g + shade + water * 7) + ',' + (b + shade + water * 4) + ')'
      ctx.fillRect((t.col + (t.row & 1) * 0.5) * w - 1, t.row * h - 1, w + 1.5, h + 1.5)
    }
    const p = map.center(world.buildings[0])
    ctx.fillStyle = '#1460f4bb'
    for (const t of world.tiles) if (t.owner) {
      const center = map.center(t)
      ctx.fillRect((center.x / DX - 0.5) * w, (center.y / DY - 0.5) * h, w + 0.25, h + 0.25)
    }
    ctx.beginPath()
    ctx.arc(p.x / DX * w, p.y / DY * h, 6, 0, Math.PI * 2)
    ctx.fillStyle = '#1154d7'
    ctx.fill()
    ctx.lineWidth = 3
    ctx.strokeStyle = '#fff6bf'
    ctx.stroke()
  }

  draw(camera: Camera) {
    const { canvas, map } = this
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(this.base, 0, 0)
    const b = camera.bounds
    const x = canvas.width / map.width, y = canvas.height / map.height
    ctx.save()
    ctx.shadowColor = '#0a1718'
    ctx.shadowBlur = 6
    ctx.strokeStyle = '#fffce9'
    ctx.lineWidth = 3.5
    ctx.strokeRect(x * b.left, y * b.top, x * (b.right - b.left), y * (b.bottom - b.top))
    ctx.restore()
  }
}
