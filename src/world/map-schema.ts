import { z } from 'zod'
import { sizes, regions, surfaceList } from './atlas'
import type { Region } from './atlas'
const percent = z.int().min(0).max(100)
export const settingsSchema = z.strictObject({
  size: z.literal(sizes),
  type: z.enum(Object.keys(regions) as Region[]),
  seed: z.int().min(0).max(4294967295),
  forest: percent,
  richness: percent,
  mountains: percent,
  water: percent,
  players: z.int().min(1).max(8),
})
export function mapLists(size: number) {
  const id = z
      .int()
      .min(0)
      .lt(size * size),
    coord = z.int().min(0).lt(size)
  return {
    starts: z
      .array(z.strictObject({ col: coord, row: coord }))
      .min(1)
      .max(8),
    sites: z
      .array(
        z.strictObject({
          id,
          kind: z.enum(['coal', 'ironOre', 'goldOre', 'fish']),
          capacity: z.int().min(1).max(1000000),
        })
      )
      .max(size * size),
    landmarks: z.array(id).max(size * size),
  }
}
export const coverSchema = z.enum(surfaceList)
