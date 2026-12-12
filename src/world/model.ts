import type { Cell, Size } from './hex'
import { inBounds, index } from './hex'

export type Terrain = 'grass' | 'forest' | 'rock' | 'mountain' | 'water' | 'sand'
export type ResourceKind = 'tree' | 'stone' | 'ore'
export interface Tile extends Cell {
  terrain: Terrain
  /** Signed relief used for depth and shoreline interpolation. */
  elevation: number
  /** Height of the surface above sea level, in metres. */
  height: number
  /** Steepest absolute grade to a neighbour, in degrees. */
  slope: number
  moisture: number
  owner: number | null
}
export interface Resource extends Cell {
  id: number
  kind: ResourceKind
  amount: number
}
export interface Building extends Cell {
  id: number
  kind: 'hall'
  owner: number
  footprint: Cell[]
  entrances: Cell[]
}
export interface Goods { kind: ResourceKind; amount: number }
export interface World extends Size {
  seed: number
  generatorVersion: number
  tiles: Tile[]
  resources: Map<number, Resource>
  buildings: Building[]
  goods: Map<number, Goods>
  barriers: Set<number>
}
export function tileAt(world: World, p: Cell) {
  return inBounds(world, p) ? world.tiles[index(world, p)] : undefined
}
