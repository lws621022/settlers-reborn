import { market, valley, valleyResource } from './valley'
import economy from '../data/economy.json'
import settings from '../data/world.json'
import { clamp, field, mix, random, smooth } from '../core/random'
import { distance, index, neighbors, planar, type Cell } from './hex'
import { type Tile, type World, type ResourceKind, tileAt } from './model'
import { biome, slopeAt } from './terrain'

const { width, height, territoryRadius } = settings

function createTile(seed: number, col: number, row: number): Tile {
  const { x, y } = planar({ col, row })
  const edge = Math.max(Math.abs(2 * x / width - 1), Math.abs(2 * row / height - 1))
  const relief = field(seed + 10, x, y, 26)
  const hills = field(seed + 50, x, y, 12)
  const elevation = (relief - 0.40) * 22 + (hills - 0.44) * 9
    - 11 * smooth(clamp((edge - 0.67) / 0.32))
  const moisture = field(seed + 20, x, y, 9)
  return { col, row, elevation, height: Math.max(0, elevation), slope: 0, moisture,
    terrain: biome(elevation, moisture), owner: null }
}

/** Favour central valleys with a coast, timber and high ground nearby. */
function chooseStart(world: World): Tile {
  let best = world.tiles[index(world, { col: width / 2, row: height / 2 })]
  let bestScore = -Infinity
  for (let row = 36; row <= 92; row += 2) {
    for (let col = 36; col <= 92; col += 2) {
      const candidate = world.tiles[row * width + col]
      let sea = 0, high = 0, canopy = 0, wet = 0
      for (let dy = -12; dy <= 12; dy += 2) {
        for (let dx = -12; dx <= 12; dx += 2) {
          const d = dx * dx + 0.75 * dy * dy
          if (d > 145) continue
          const t = world.tiles[(row + dy) * width + col + dx]
          if (t.terrain === 'water') {
            if (d < 48) wet++
            else sea++
          }
          if (t.terrain === 'mountain') high++
          if (t.terrain === 'forest') canopy++
        }
      }
      const score = Math.min(sea, 14) + Math.min(high, 6) * 2 + Math.min(canopy, 30) * 0.5
        - wet * 2 - Math.abs(candidate.elevation - 3) - Math.hypot(row - 64, col - 64) * 0.25
      if (score > bestScore) {
        bestScore = score
        best = candidate
      }
    }
  }
  return best
}

function settle(world: World, start: Cell) {
  const center = planar(start)
  const footprint: Cell[] = []
  for (const t of world.tiles) {
    const { x, y } = planar(t)
    const radius = Math.hypot(x - center.x, y - center.y)
    if (radius > territoryRadius + 3) continue
    const edge = (world.generatorVersion === economy.generatorVersion ? economy.territoryRadius : territoryRadius) + (field(world.seed + 88, x, y, 5) - 0.5) * 3.5
    const influence = smooth(clamp((radius - 2.6) / 5.4))
    t.elevation = mix(3, t.elevation, influence)
    t.moisture = mix(0.38, t.moisture, smooth(clamp((radius - 2.2) / 2.8)))
    t.height = Math.max(0, t.elevation)
    t.terrain = biome(t.elevation, t.moisture)
    if (radius < edge && t.terrain !== 'water') t.owner = 1
    if (distance(t, start) <= 1) footprint.push({ col: t.col, row: t.row })
  }
  // Water can split the edge of a claim. Retain only the connected component
  // containing the hall so a new player never owns an isolated islet.
  const connected = new Set<Tile>([tileAt(world, start)!])
  for (const t of connected) {
    for (const p of neighbors(world, t)) {
      const n = tileAt(world, p)!
      if (n.owner === 1) connected.add(n)
    }
  }
  for (const t of world.tiles) if (t.owner && !connected.has(t)) t.owner = null
  world.buildings.push({ id: 1, col: start.col, row: start.row, owner: 1, kind: 'hall', footprint,
    entrances: [{ col: start.col, row: start.row + 2 }] })
}

function resourceAt(seed: number, tile: Tile): ResourceKind | undefined {
  const roll = random(seed + 30, tile.col, tile.row)
  switch (tile.terrain) {
    case 'forest': return roll < 0.85 ? 'tree' : undefined
    case 'grass': return roll < 0.045 ? 'tree' : roll < 0.06 ? 'stone' : undefined
    case 'rock': return roll < 0.19 ? 'ore' : roll < 0.69 ? 'stone' : undefined
    case 'mountain': return roll < 0.16 ? 'ore' : roll < 0.42 ? 'stone' : undefined
    default: return undefined
  }
}

export function generateWorld(seed: number, generatorVersion = settings.generatorVersion): World {
  if (![settings.generatorVersion, economy.generatorVersion, 3].includes(generatorVersion)) throw Error('Unknown generator version')
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Invalid uint32 seed')
  const world: World = { width, height, seed, generatorVersion, tiles: [], resources: new Map(),
    buildings: [], goods: new Map(), barriers: new Set() }
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) world.tiles.push(createTile(seed, col, row))
  }
  if(generatorVersion===3)for(const tile of world.tiles)valley(tile,seed)
  const start = generatorVersion===3 ? market : chooseStart(world)
  settle(world, start)
  for (const t of world.tiles) {
    t.slope = slopeAt(world, t)
    if (distance(t, start) <= 2) continue
    const original = resourceAt(seed,t)
    const kind = generatorVersion===3 ? valleyResource(t,original) : original
    if (!kind) continue
    const id = index(world, t)
    world.resources.set(id, { id, col: t.col, row: t.row, kind, amount: settings.resources[kind].amount })
  }
  return world
}
