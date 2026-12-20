import { field, mix, clamp, smooth } from '../core/random'
import type { Tile, ResourceKind } from './model'
import { distance } from './hex'
import { biome } from './terrain'

/** Fixed showcase basin. Outside the valley keep the seed's original relief. */
export const market = { col: 64, row: 64 }
export function valley(t: Tile, seed: number) {
  const { col: x, row: y } = t
  const d = distance(t, market),
    jitter = field(seed + 87, x, y, 4) - 0.5
  const ridge = Math.max(0, 58 - y + jitter * 1.6)
  const lake = Math.max(0, 5.2 - Math.hypot(x - 53, (y - 66) * 0.9) + jitter)
  const floor = 2.8 + jitter * 0.75 + Math.min(7, ridge * 1.2) - lake * 1.45
  const weight = smooth(clamp((26 - d) / 7))
  t.elevation = mix(t.elevation, floor, weight)
  t.height = Math.max(0, t.elevation)
  t.moisture = mix(t.moisture, 0.42 + jitter * 0.17 + (x > 72 || y > 74 ? 0.26 : 0), weight)
  t.terrain = biome(t.elevation, t.moisture)
  if (d < 18 + jitter * 2 && t.terrain !== 'water') t.owner = 1
}
export function valleyResource(t: Tile, original: ResourceKind | undefined): ResourceKind | undefined {
  const { col: x, row: y } = t
  if (distance(t, market) > 18) return original
  if ((x === 69 && y === 66) || (x === 60 && y === 69)) return 'stone'
  if ((x === 70 && y >= 61 && y <= 64) || (y === 71 && x >= 60 && x <= 66)) return 'tree'
  if (x >= 56 && x <= 72 && y >= 55 && y <= 74) return undefined
  return original
}
