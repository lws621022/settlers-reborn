import type { WorkerSystem } from '../simulation/workers/system'
import type { Logistics } from '../simulation/logistics/system'
import type { Simulation } from '../simulation/systems'
import type { WorldChanges } from '../world/changes'
import type { Building, Pile, Resource, Terrain } from '../world/model'
import { version } from '../../package.json'

export const gameVersion = version
export const schemaVersion = 6
export const fileLimit = 64 * 1024 * 1024
export type SlotKind = 'manual' | 'quick' | 'auto'
export interface SaveInfo {
  id: string
  name: string
  slot: SlotKind
  createdAt: number
  modifiedAt: number
  gameVersion: string
  schemaVersion: number
  generatorVersion: number
  seed: number
  tick: number
  seconds: number
  population: number
  buildings: number
  thumbnail?: string
}
export interface ViewState {
  x: number
  y: number
  zoom: number
  grid: boolean
  borders: boolean
  worker?: number
  building?: number
}
export type TileRecord = [
  terrain: Terrain,
  elevation: number,
  height: number,
  slope: number,
  moisture: number,
  owner: number | null,
]
export type FactionState = Pick<SimulationState,'crew'|'logistics'|'frontier'|'military'>
export interface SimulationState {
  skirmish?: {
    options: import('../simulation/skirmish/settings').Settings
    minds: import('../simulation/skirmish/planner').Brain[]
    firstContact:number
    outcomeTick:number
    second:FactionState
  }
  military: ReturnType<import('../simulation/military/system').MilitarySystem['checkpoint']> | null
  frontier: ReturnType<import('../simulation/territory/system').TerritorySystem['checkpoint']> | null
  player: { id: 1 }
  clock: ReturnType<Simulation['checkpoint']>
  world: {
    width: number
    height: number
    seed: number
    generatorVersion: number
    atlas?: import('../world/atlas').Atlas
    tiles: TileRecord[]
    resources: Resource[]
    goods: Pile[]
    buildings: Building[]
    barriers: number[]
    changes: ReturnType<WorldChanges['checkpoint']>
  }
  crew: ReturnType<WorkerSystem['checkpoint']>
  logistics: ReturnType<Logistics['checkpoint']>
}
export interface SaveSnapshot extends SaveInfo {
  state: SimulationState
  view?: ViewState
  checksum: string
}
export type Draft = Omit<SaveSnapshot, 'checksum'>
export interface Game {
  simulation: Simulation
  crew: WorkerSystem
}
