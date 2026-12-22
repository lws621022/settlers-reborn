import cfg from '../data/atlas.json'
import { clamp, field, mix, random, smooth } from '../core/random'
import { base, empty, tile, type Surface, type Settings, type Site, type DraftWorld } from './atlas'
import { distance, neighbors, index } from './hex'
import { slopeAt } from './terrain'
import { drainage } from './drainage'
import recipes from '../data/recipes.json'
const yieldSize = {
  coal: recipes.digCoal.outputs.coal,
  ironOre: recipes.digIron.outputs.ironOre,
  goldOre: recipes.digGold.outputs.goldOre,
}

const points = [
  [0.5, 0.5],
  [0.2, 0.2],
  [0.8, 0.8],
  [0.8, 0.2],
  [0.2, 0.8],
  [0.5, 0.2],
  [0.5, 0.8],
  [0.2, 0.5],
]
const round = (x: number) => Math.round(x * 100) / 100

function land(s: Settings, x: number, y: number) {
  const { seed, size } = s,
    u = x / (size - 1),
    v = y / (size - 1)
  const z = field(seed + 410, x, y, size * 0.33),
    fold = field(seed + 510, x, y, Math.max(11, size * 0.1))
  const spine = Math.abs(2 * u - 1 + 0.25 * (fold - 0.5))
  const ridge = Math.pow(1 - Math.abs(2 * field(seed + 524, x, y, size * 0.21) - 1), 4)
  const edge = smooth(clamp(Math.min(u, v, 1 - u, 1 - v) * 7))
  const mountain = s.mountains / 50
  const shift = (s.water - 36) * 0.087
  const low = 3 + (z - 0.5) * 9 + (fold - 0.5) * 4 - shift
  const h =
    s.type === 'islands'
      ? (z - 0.51) * 27 + (fold - 0.5) * 7 + mountain * ridge * 3 - shift
      : s.type === 'alpine'
        ? low + mountain * (ridge * 12 + 3 * fold)
        : s.type === 'desert'
          ? low + mountain * (ridge * 4) + 0.65 * Math.sin(x * 0.37 + fold * 5)
          : low + mountain * (spine * 9 + ridge * 3) - 3.8 * Math.exp(-spine * spine * 75)
  return mix(-4, h, edge)
}

function resources(w: DraftWorld) {
  const { settings: s, sites, starts, cover } = w.atlas
  const scale = s.richness / 55
  for (const t of w.tiles) {
    const { col: x, row: y, terrain } = t,
      id = index(w, t)
    t.slope = slopeAt(w, t)
    const near = starts.some((p) => distance(p, t) < 6)
    const coast = terrain === 'water' && neighbors(w, t).some((c) => w.tiles[index(w, c)].terrain !== 'water')
    if (coast && random(s.seed + 840, x, y) < 0.3 * scale)
      sites.push({ id, kind: 'fish', capacity: cfg.fish })
    if (terrain === 'water' || near) continue
    const rocky = terrain === 'rock' || terrain === 'mountain'
    if (rocky && random(s.seed + 845, x, y) < 0.04 * scale) {
      const kind = (['coal', 'ironOre', 'goldOre'] as const)[Math.floor(random(s.seed + 848, x, y) * 3)]
      sites.push({ id, kind, capacity: cfg.batches * yieldSize[kind] })
    }
    const tree = terrain === 'forest' ? 0.52 : cover[id] === 'oasis' ? 0.21 : terrain === 'grass' ? 0.042 : 0
    const roll = random(s.seed + 830, x, y)
    const kind =
      roll < (tree * scale * s.forest) / 52
        ? 'tree'
        : roll < ((tree * s.forest) / 52 + (rocky ? 0.25 : 0.012)) * scale
          ? 'stone'
          : undefined
    if (kind) w.resources.set(id, { col: x, row: y, id, kind, amount: cfg[kind] })
  }
  // Every start has a guaranteed small, finite stand with open carrier access.
  for (const p of starts)
    for (const [dx, dy, kind] of [
      [-4, 0, 'tree'],
      [-4, 1, 'tree'],
      [4, 0, 'stone'],
    ] as const) {
      const col = p.col + dx,
        row = p.row + dy,
        id = index(w, { col, row })
      w.resources.set(id, { id, col, row, kind, amount: cfg[kind] })
    }
  sites.sort((a: Site, b: Site) => a.id - b.id)
}

/** Tile traversal is divided into strips. Drainage uses the entire elevation field at strip boundaries. */
export function generateRegion(s: Settings) {
  const w = empty(s),
    { size, seed } = s,
    n = size * size
  const { starts, cover } = w.atlas
  for (const [x, y] of points.slice(0, s.players))
    starts.push({ col: Math.round(size * x), row: Math.round(size * y) })
  const h = new Float64Array(n),
    safe = new Uint8Array(n)
  for (let row = 0; row < size; row += 32)
    for (let i = row * size; i < (row + 32) * size; i++) {
      const col = i % size,
        y = Math.floor(i / size),
        p = { col, row: y }
      let d = Infinity
      for (const start of starts) d = Math.min(d, distance(start, p))
      const flat = s.players === 1 ? Math.min(11, size * 0.12) : 5
      const z = land(s, col, y)
      safe[i] = Number(d <= flat)
      h[i] = round(mix(3, z, smooth(clamp((d - flat) / 4))))
    }
  const { sea, lake, stream, level } = drainage(w, h, safe, s.water)
  for (let row = 0; row < size; row += 32)
    for (let i = row * size; i < (row + 32) * size; i++) {
      const x = i % size,
        y = Math.floor(i / size),
        p = { col: x, row: y }
      const z = sea[i] ? Math.min(-0.14, h[i]) : lake[i] || stream[i] ? level[i] : h[i]
      const lush = field(seed + 777, x, y, size * 0.108)
      const bank = neighbors(w, p).some((c) => {
        const j = index(w, c)
        return stream[j] || lake[j] || sea[j]
      })
      const oasis = s.type === 'desert' && (bank || lush > 0.71 || (safe[i] && lush > 0.46))
      const moisture = round(
        clamp(
          s.type === 'desert' && !oasis
            ? 0.06
            : 0.17 + lush * 0.6 + (bank ? 0.18 : 0) + (s.forest - 52) * 0.006
        )
      )
      const k: Surface = sea[i]
        ? z < -1.65
          ? 'deep'
          : 'shallow'
        : lake[i]
          ? 'lake'
          : stream[i]
            ? 'river'
            : z >= 11.2
              ? 'snow'
              : z >= 8.4
                ? 'mountain'
                : z >= 6.5
                  ? 'rock'
                  : oasis
                    ? 'oasis'
                    : z < 0.78
                      ? 'sand'
                      : s.type === 'desert'
                        ? 'desert'
                        : moisture > 0.54 && s.forest > 0
                          ? 'forest'
                          : 'grass'
      cover.push(k)
      const owned = base[k] !== 'water' && distance(p, starts[0]) <= cfg.startRadius + 2 * (lush - 0.5)
      w.tiles.push(tile(i, size, k, z, moisture, owned))
    }
  resources(w)
  return w
}
