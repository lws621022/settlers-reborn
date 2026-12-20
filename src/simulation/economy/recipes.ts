import raw from '../../data/recipes.json'
import config from '../../data/economy.json'
import type { Profession } from '../workers/model'
import type { Building, BuildingKind, Material, World } from '../../world/model'
import type { Stock } from '../logistics/inventory'
import { index } from '../../world/hex'

export interface Recipe {
  id: string
  name: string
  building: BuildingKind
  role: Profession
  tool: Material | ''
  inputs: Partial<Stock>
  outputs: Partial<Stock>
  work: number
  maxWorkers: number
  inputCapacity: number
  outputCapacity: number
  priority: number
  paused: boolean
  condition: 'aquifer' | 'staffed' | 'vein' | 'shore'
}
export const recipes: Record<string, Recipe> = raw as Record<string, Recipe>
export const entries = (q: Partial<Stock>) => Object.entries(q) as [Material, number][]
export const roles = Object.keys(config.roles) as Profession[]
export const toolFor = (role: Profession) => (config.roles[role].tool || null) as Material | null

export function aquifer(world: World, b: Building) {
  const t = world.tiles[index(world, b)]
  return (
    t.owner === b.owner &&
    t.terrain !== 'water' &&
    t.height <= config.wellElevation &&
    t.moisture >= config.wellMoisture
  )
}
