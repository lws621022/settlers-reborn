import cfg from '../../data/industry.json'
import { random } from '../../core/random'
import { neighbors, index, type Size, type Cell } from '../../world/hex'
import type { Terrain } from '../../world/model'
import { recipes } from './recipes'

export const minerals = ['coal', 'ironOre', 'goldOre'] as const
export type Yield = (typeof minerals)[number] | 'fish'
const extraction = { coal: 'digCoal', ironOre: 'digIron', goldOre: 'digGold', fish: 'catchFish' }
export const batch = (kind: Yield) => recipes[extraction[kind]].outputs[kind]!
export interface Deposit extends Cell {
  id: number
  kind: Yield
  owner: null
  radius: number
  capacity: number
  left: number
  extracted: number
  renewed: number
  next: number
  known: boolean
  claims: number[]
}

/** Only reads the stored terrain. Independent coordinate streams never consume map RNG. */
export function deposits(
  world: Size & { seed: number; generatorVersion: number; atlas?: import('../../world/atlas').Atlas },
  terrain: (i: number) => Terrain,
  tick: number
) {
  if (world.atlas) return world.atlas.sites.map(({id,kind,capacity}): Deposit => ({
    id, kind, capacity, col:id % world.width, row:Math.floor(id/world.width),
    owner: null, radius:kind==='fish'?1:cfg.mineRange, left:capacity, extracted:0, renewed:0,
    next:kind==='fish'?tick+cfg.fishTicks:0, known:kind==='fish', claims:[]
  }))
  const nodes: Deposit[] = []
  const { seed, width, height } = world
  for (let id = 0; id < width * height; id++) {
    const t = terrain(id),
      col = id % width,
      row = Math.floor(id / width)
    const point = { col, row }
    const slot = world.generatorVersion === 3 && row === 54 ? [59, 64, 69].indexOf(col) : -1
    let kind: Yield
    if (slot !== -1) kind = minerals[slot]
    else if (t === 'water') {
      if (
        !neighbors(world, point).some((p) => terrain(index(world, p)) !== 'water') ||
        (random(seed + 11301, col, row) > 0.34 &&
          !(world.generatorVersion === 3 && col >= 53 && col < 58 && row >= 63 && row <= 69))
      )
        continue
      kind = 'fish'
    } else {
      if (
        !['mountain', 'rock'].includes(t) ||
        random(seed + 11707, col, row) > 0.06 ||
        (world.generatorVersion === 3 && Math.abs(col - 64) < 12 && row >= 50 && row <= 60)
      )
        continue
      kind = minerals[Math.floor(random(seed + 11719, col, row) * 3)]
    }
    const capacity = kind === 'fish' ? cfg.fishCapacity : cfg.veinBatches * batch(kind)
    nodes.push({
      ...point,
      id,
      kind,
      owner: null,
      radius: kind === 'fish' ? 1 : cfg.mineRange,
      capacity,
      left: capacity,
      extracted: 0,
      renewed: 0,
      next: kind === 'fish' ? tick + cfg.fishTicks : 0,
      known: kind === 'fish',
      claims: [],
    })
  }
  return nodes
}
