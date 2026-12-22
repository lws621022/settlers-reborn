import { neighbors,index } from '../../world/hex'
import { clamp, random } from '../../core/random'
import type { Point } from '../../world/hex'
import type { Tile } from '../../world/model'
import { DX, DY, type Projection } from '../projection'
import { paint } from './paint'

interface Vertex extends Point {
  elevation: number
  moisture: number
  bank?: number
  light: number
}

function vertex(map: Projection, col: number, row: number): Vertex {
  const { world } = map
  const r = clamp(row, 0, world.height - 1)
  const c = clamp(col, 0, world.width - 1)
  const i = r * world.width + c
  const p = map.centers[i], t = world.tiles[i]
  const dx = world.tiles[i + Number(c < world.width - 1)].height - world.tiles[i - Number(c > 0)].height
  const dy = world.tiles[i + (r < world.height - 1 ? world.width : 0)].height
    - world.tiles[i - (r > 0 ? world.width : 0)].height
  const k = world.atlas?.cover[i]
  const z = !k ? t.elevation : k==='snow'?18:k==='river'?-2:k==='lake'?-2.5:k==='deep'?-4:k==='shallow'?-.85:
    k==='desert'?2:k==='sand'?.55:k==='mountain'?9:k==='rock'?7:3
  // A narrow channel keeps a visible width even between snow peaks. Use a signed
  // shore field, gently eroding isolated points, independent of physical slope.
  let bank
  if(k){
    const water=t.terrain==='water'
    let same=0
    for(const n of neighbors(world,t)) if((world.tiles[index(world,n)].terrain==='water')===water)same++
    bank=(water?-1:1)*(.55+same*.09)
  }
  return {
    bank,
    x: p.x + (col - c + ((row & 1) - (r & 1)) / 2) * DX, y: p.y + (row - r) * DY,
    elevation: z, moisture: k==="desert"?-.75:k==="oasis"?.92:k==="forest"?Math.max(.6,t.moisture):t.moisture, light: clamp(dx * 6 + dy * 5, -30, 26),
  }
}

// Each triangle connects three hex centres. Sample in projected space so the
// relief, shore and colour fields remain continuous across chunk boundaries.
function triangle(pixels: Uint32Array, size: number, origin: Point, halls: Point[], a: Vertex, b: Vertex, c: Vertex) {
  const x0 = Math.max(origin.x, Math.ceil(Math.min(a.x, b.x, c.x)))
  const x1 = Math.min(origin.x + size - 1, Math.floor(Math.max(a.x, b.x, c.x)))
  const y0 = Math.max(origin.y, Math.ceil(Math.min(a.y, b.y, c.y)))
  const y1 = Math.min(origin.y + size - 1, Math.floor(Math.max(a.y, b.y, c.y)))
  const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y
  const inv = 1 / (bx * cy - cx * by)
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const u = ((x - a.x) * cy - (y - a.y) * cx) * inv
      const v = ((y - a.y) * bx - (x - a.x) * by) * inv
      const w = 1 - u - v
      if (u < -1e-7 || v < -1e-7 || w < -1e-7) continue
      let z = a.elevation * w + b.elevation * u + c.elevation * v
      if(a.bank!==undefined) {
        const edge=a.bank*w+b.bank!*u+c.bank!*v
        const blend=clamp((Math.abs(edge)-.25)*3.4)
        z=edge*2.4*(1-blend)+z*blend
      }
      const wet = a.moisture * w + b.moisture * u + c.moisture * v
      const light = a.light * w + b.light * u + c.light * v
      pixels[(y - origin.y) * size + x - origin.x] = paint(x, y, z, wet, light, halls, a.bank!==undefined)
    }
  }
}

function scatter(ctx: CanvasRenderingContext2D, t: Tile, p: Point, seed: number, halls: Point[]) {
  if (t.terrain === 'water' || t.terrain === 'mountain') return
  if (halls.some(home => Math.abs(p.x - home.x) < 100 && Math.abs(p.y - home.y) < 45)) return
  const rand = (n: number) => random(seed + n, t.col, t.row)
  const grass = t.terrain === 'grass' || t.terrain === 'forest'
  const count = grass ? 17 : 6
  for (let i = 0; i < count; i++) {
    const x = p.x + (rand(i * 4) - 0.5) * DX, y = p.y + (rand(i * 4 + 1) - 0.5) * DY
    const h = 1 + rand(i * 4 + 2) * 3
    if (grass) {
      ctx.fillStyle = rand(i * 4 + 3) > 0.5 ? '#364d1f55' : '#f3f49470'
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x - 2, y - h)
      ctx.lineTo(x + 1, y - 1)
      ctx.lineTo(x + 3, y - h * 1.2)
      ctx.lineTo(x + 2, y)
      ctx.fill()
    } else {
      ctx.fillStyle = '#76573455'
      ctx.fillRect(x, y, h, 1)
      ctx.fillStyle = '#ffffde88'
      ctx.fillRect(x, y - 1, h, 1)
    }
  }
  if (!grass || rand(71) > 0.22) return
  const petal = rand(72) > 0.5 ? '#fff6cb' : rand(73) > 0.4 ? '#ffdf4c' : '#e59066'
  for (let i = 0; i < 9; i++) {
    const x = p.x + (rand(80 + i) - 0.5) * 27, y = p.y + (rand(90 + i) - 0.5) * 13
    ctx.fillStyle = '#334f1a99'
    ctx.fillRect(x, y, 1.5, 2.5)
    ctx.fillStyle = petal
    ctx.fillRect(x - 0.5, y - 1, 2, 1.7)
  }
}

export function raster(map: Projection, origin: Point, size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const data = ctx.createImageData(size, size)
  const pixels = new Uint32Array(data.data.buffer)
  const halls = map.world.buildings.map(b => map.center(b)).filter(p =>
    p.x > origin.x - 160 && p.x < origin.x + size + 160 && p.y > origin.y - 110 && p.y < origin.y + size + 110)
  const bottom = Math.ceil((origin.y + size + map.maxRise) / DY)
  const right = Math.ceil((origin.x + size) / DX)
  for (let row = Math.floor(origin.y / DY) - 2; row <= bottom; row++) {
    for (let col = Math.floor(origin.x / DX) - 2; col <= right; col++) {
      const a = vertex(map, col, row), b = vertex(map, col + 1, row)
      const c = vertex(map, col, row + 1), d = vertex(map, col + 1, row + 1)
      if (row & 1) {
        triangle(pixels, size, origin, halls, a, c, d)
        triangle(pixels, size, origin, halls, a, b, d)
      } else {
        triangle(pixels, size, origin, halls, a, b, c)
        triangle(pixels, size, origin, halls, b, c, d)
      }
    }
  }
  ctx.putImageData(data, 0, 0)
  ctx.translate(-origin.x, -origin.y)
  const bounds = { left: origin.x, top: origin.y, right: origin.x + size, bottom: origin.y + size }
  for (const t of map.visible(bounds, DX)) scatter(ctx, t, map.center(t), map.world.seed, halls)
  return canvas
}
