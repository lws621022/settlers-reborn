import settings from '../data/world.json'
import { spacingMetres } from '../data/navigation.json'
import { neighbors, index } from './hex'
import type { Terrain, Tile, World } from './model'

export function biome(elevation: number, moisture: number): Terrain {
  if (elevation <= settings.seaLevel) return 'water'
  if (elevation < settings.beachLevel) return 'sand'
  if (elevation >= settings.mountainLevel) return 'mountain'
  if (elevation >= settings.rockLevel) return 'rock'
  return moisture > settings.forestMoisture ? 'forest' : 'grass'
}

export function slopeAt(world: World, t: Tile) {
  let rise = 0
  for (const n of neighbors(world, t)) {
    rise = Math.max(rise, Math.abs(world.tiles[index(world, n)].height - t.height))
  }
  return Math.atan(rise / spacingMetres) * 180 / Math.PI
}
