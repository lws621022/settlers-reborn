import { WorldChanges } from '../../src/world/changes'
import type { Tile, Building } from '../../src/world/model'
export const cell = (col: number, row: number) => ({ col, row })

export function plain(width = 9, height = 7) {
  const tiles = Array.from({ length: width * height }, (_, i): Tile => ({
    ...cell(i % width, Math.floor(i / width)), terrain: 'grass', height: 3, elevation: 3,
    moisture: 0.4, slope: 0, owner: null,
  }))
  return new WorldChanges({ width, height, seed: 42, generatorVersion: 1, tiles,
    resources: new Map(), goods: new Map(), barriers: new Set(), buildings: [] })
}

export const building: Building = {
  id: 2, kind: 'hall', owner: 1, ...cell(4, 3), footprint: [cell(4, 3), cell(5, 3)],
  entrances: [cell(4, 4)],
}
