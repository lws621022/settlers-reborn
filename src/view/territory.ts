import { Graphics } from 'pixi.js'
import { neighbor, type Point } from '../world/hex'
import { tileAt } from '../world/model'
import type { Projection } from './projection'

const key = (p: Point) => Math.round(p.x * 100) + ':' + Math.round(p.y * 100)

export function territoryLoops(map: Projection, owner: number, claimed: ReadonlySet<number>): Point[][] {
  const edges = new Map<string, [Point, Point]>()
  for (const id of claimed) {
    const tile = map.world.tiles[id]
    const points = map.corners(tile)
    for (let i = 0; i < 6; i++) {
      if (tileAt(map.world, neighbor(tile, i))?.owner !== owner) {
        edges.set(key(points[i]), [points[i], points[(i + 1) % 6]])
      }
    }
  }
  const loops: Point[][] = []
  while (edges.size) {
    const first = edges.keys().next().value!
    const loop: Point[] = []
    let next = first
    while (edges.has(next)) {
      const [a, b] = edges.get(next)!
      edges.delete(next)
      loop.push(a)
      next = key(b)
    }
    loops.push(loop)
  }
  return loops
}

export function drawTerritory(map: Projection, claimed: ReadonlySet<number>) {
  const line = new Graphics()
  const flags: Point[] = []
  for (let loop of territoryLoops(map, 1, claimed)) {
    for (let pass = 0; pass < 3; pass++) {
      loop = loop.map((p, i) => {
        const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length]
        return { x: (2 * p.x + a.x + b.x) / 4, y: (2 * p.y + a.y + b.y) / 4 }
      })
    }
    const points = loop.flatMap(p => [p.x, p.y])
    line.poly(points).stroke({ color: 0x15356b, alpha: 0.32, width: 8, join: 'round' })
    line.poly(points).stroke({ color: map.colors?.[1]??0x235ddc, alpha: 0.94, width: 4.5, join: 'round' })
    const perimeter = loop.reduce((sum, p, i) => {
      const next = loop[(i + 1) % loop.length]
      return sum + Math.hypot(next.x - p.x, next.y - p.y)
    }, 0)
    const spacing = perimeter / Math.max(1, Math.round(perimeter / 255))
    let offset = 0, nextFlag = spacing / 2
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i], b = loop[(i + 1) % loop.length]
      const len = Math.hypot(a.x - b.x, a.y - b.y)
      if (offset + len >= nextFlag) {
        const t = (nextFlag - offset) / len
        flags.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) })
        nextFlag += spacing
      }
      for (let j = -(offset % 16); j < len; j += 16) {
        if (j + 9 <= 0) continue
        const start = Math.max(0, j / len), end = Math.min(1, (j + 9) / len)
        line.moveTo(a.x + start * (b.x - a.x), a.y + start * (b.y - a.y))
        line.lineTo(a.x + end * (b.x - a.x), a.y + end * (b.y - a.y))
      }
      offset += len
    }
    line.stroke({ color: map.colors?0xffefb0:0xa4e3ff, width: 1.9, cap: 'round' })
  }
  return { line, flags }
}
