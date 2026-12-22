import type { Cell } from './hex'
import type { Material, Terrain, World, Tile } from './model'
import cfg from '../data/atlas.json'

export const sizes = [64, 128, 256, 512] as const
export const regions = { valley: '河谷', islands: '群島', alpine: '高山', desert: '沙漠' }
export type Region = keyof typeof regions
export interface Settings {
  size: number
  type: Region
  seed: number
  forest: number
  richness: number
  mountains: number
  water: number
  players: number
}
export const defaults: Settings = { ...cfg.defaults, type: 'valley' }
export const surfaces = {
  grass: '草地',
  forest: '森林',
  sand: '沙地',
  rock: '岩石',
  mountain: '山脈',
  snow: '雪地',
  shallow: '淺水',
  deep: '深水',
  river: '河流',
  lake: '湖泊',
  desert: '沙漠',
  oasis: '綠洲',
}
export type Surface = keyof typeof surfaces
export const surfaceList = Object.keys(surfaces) as Surface[]
export const base: Record<Surface, Terrain> = {
  grass: 'grass',
  forest: 'forest',
  sand: 'sand',
  rock: 'rock',
  mountain: 'mountain',
  snow: 'mountain',
  shallow: 'water',
  deep: 'water',
  river: 'water',
  lake: 'water',
  desert: 'sand',
  oasis: 'grass',
}
export const heightFor: Record<Surface, number> = {
  grass: 3,
  forest: 3,
  sand: 0.65,
  rock: 7,
  mountain: 9,
  snow: 12,
  shallow: -0.8,
  deep: -4,
  river: -0.4,
  lake: -0.9,
  desert: 2,
  oasis: 2,
}
export type NodeKind = 'coal' | 'ironOre' | 'goldOre' | 'fish'
export interface Site {
  id: number
  kind: NodeKind
  capacity: number
}
export type Allowance = Partial<Record<Material, number>>
export interface Mode {
  free: boolean
  fast: boolean
  unlimited: boolean
  outside: boolean
}
export const normal: Mode = { free: false, fast: false, unlimited: false, outside: false }
export interface Atlas {
  settings: Settings
  starts: Cell[]
  cover: Surface[]
  sites: Site[]
  landmarks: number[]
  mode: Mode
  grants: Allowance
}
export interface DraftWorld extends World {
  atlas: Atlas
}
export function empty(settings: Settings): DraftWorld {
  const { size, seed } = settings
  if (
    !sizes.some((x) => x === size) ||
    !Object.hasOwn(regions, settings.type) ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 4294967295 ||
    !Number.isInteger(settings.players) ||
    settings.players < 1 ||
    settings.players > 8 ||
    ![settings.forest, settings.richness, settings.mountains, settings.water].every(
      (x) => Number.isInteger(x) && x >= 0 && x <= 100
    )
  )
    throw Error('無效地圖設定')
  return {
    seed,
    width: size,
    height: size,
    generatorVersion: 4,
    tiles: [],
    resources: new Map(),
    buildings: [],
    goods: new Map(),
    barriers: new Set(),
    atlas: {
      settings: { ...settings },
      starts: [],
      cover: [],
      sites: [],
      landmarks: [],
      mode: { ...normal },
      grants: {},
    },
  }
}
export function tile(
  id: number,
  size: number,
  cover: Surface,
  elevation: number,
  moisture: number,
  owned: boolean
): Tile {
  return {
    col: id % size,
    row: Math.floor(id / size),
    terrain: base[cover],
    height: Math.max(0, elevation),
    elevation,
    moisture,
    slope: 0,
    owner: owned ? 1 : null,
  }
}
export function surfaceName(world: World, t: Tile) {
  return world.atlas ? surfaces[world.atlas.cover[t.row * world.width + t.col]] : undefined
}
