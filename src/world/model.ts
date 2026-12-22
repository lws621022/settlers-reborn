import type { Cell, Size } from './hex'
import { inBounds, index } from './hex'
import type logistics from '../data/logistics.json'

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
export interface Field extends Cell {
  farm: number
  stage: 'tilled' | 'sown' | 'growing' | 'ripe' | 'stubble'
  since: number
  crop: 'grain'
  fertility: number
}
export interface Resource extends Cell {
  growth?: 'seedling' | 'young'
  id: number
  kind: ResourceKind
  amount: number
}
export type BuildingKind = keyof typeof import('../data/buildings.json')
export type Stage = 'foundation' | 'frame' | 'walls' | 'roof'
export interface Building extends Cell {
  id: number
  kind: BuildingKind
  stage?: Stage
  supplies?: Material[]
  owner: number
  footprint: Cell[]
  entrances: Cell[]
}
export type Material = keyof typeof logistics.materials
export type Product = Material | keyof typeof logistics.future
export interface Goods { kind: ResourceKind | Material; amount: number }
export interface Pile extends Goods, Cell {
  id: number
  owner: number
  reserved: number
  capacity: number
}
export interface Cargo { kind: Material; amount: number }
export interface World extends Size {
  atlas?: import('./atlas').Atlas
  seed: number
  generatorVersion: number
  tiles: Tile[]
  resources: Map<number, Resource>
  buildings: Building[]
  fields?: ReadonlyMap<number, Field>
  goods: Map<number, Pile>
  barriers: Set<number>
}
export function tileAt(world: World, p: Cell) {
  return inBounds(world, p) ? world.tiles[index(world, p)] : undefined
}
