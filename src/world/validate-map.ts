import defs from '../data/buildings.json'
import { MovementPolicy } from '../navigation/policy'
import cfg from '../data/atlas.json'
import { WorldChanges } from './changes'
import { base, type DraftWorld } from './atlas'
import { offset, neighbors, index, inBounds, distance, type Cell } from './hex'

export type Issue = { level: 'error' | 'warning'; message: string; cell?: Cell }
export function validateMap(w: DraftWorld, changes = new WorldChanges({ ...w }),access=new Set<number>()): Issue[] {
  const issues: Issue[] = []
  const problem = (message: string, cell?: Cell, level: Issue['level'] = 'error') => {
    issues.push({ message, cell, level })
  }
  const { starts, sites, cover, landmarks, settings } = w.atlas
  if (
    w.width !== settings.size ||
    w.height !== w.width ||
    w.tiles.length !== w.width ** 2 ||
    cover.length !== w.tiles.length ||
    starts.length !== settings.players ||
    w.seed !== settings.seed
  ) {
    problem('地圖尺寸、種子或起點數量不符')
    return issues
  }
  if (
    new Set(landmarks).size !== landmarks.length ||
    landmarks.some((id) => !Number.isInteger(id) || !w.tiles[id] || w.tiles[id].terrain === 'water')
  )
    problem('界碑位置不合法')
  const policy = new MovementPolicy(changes, 'carrier')
  if (!starts.length || starts.length > 8) problem('需要一至八個玩家起點')
  access.clear()
  for (const [i, c] of starts.entries()) {
    const label = '起點 ' + (i + 1) + ' · '
    const door = { col: c.col, row: c.row + 2 }
    if (!inBounds(w, c) || !inBounds(w, door) || neighbors(w, c).length !== 6) {
      problem(label + '超出地圖邊界', c)
      continue
    }
    if (starts.slice(0, i).some((o) => distance(c, o) < cfg.separation)) problem(label + '離其他起點太近', c)
    const foot = [c, ...neighbors(w, c)],
      blocked = new Set(foot.map((p) => index(w, p)))
    const land = (p: Cell) => i !== 0 || w.tiles[index(w, p)].owner === 1
    if (foot.some((p) => !land(p) || !policy.canStand(p) || w.tiles[index(w, p)].slope > 18)) {
      problem(label + '城鎮中心需要七格平坦、無障礙的陸地，首座須在領內', c)
    }
    if (!policy.canStand(door) || !land(door)) {
      problem(label + '入口受阻或不在領內', door)
      continue
    }
    const seen = new Set([index(w, door)]),
      queue = [door]
    let timber = false,
      stone = false,
      space = 0
    for (const p of queue) {
      const id = index(w, p)
      if (!i) access.add(id)
      if (land(p) && distance(c, p) < 9) space++
      for (const n of neighbors(w, p)) {
        const k = index(w, n)
        if (seen.has(k) || blocked.has(k)) continue
        const r = w.resources.get(k)
        if (r && land(n) && land(p) && (i === 0 || distance(c, n) <= cfg.startRadius)) {
          if (r.kind === 'tree') timber = true
          if (r.kind === 'stone') stone = true
        }
        if (Number.isFinite(policy.cost(p, n))) {
          seen.add(k)
          queue.push(n)
        }
      }
      if (i && distance(p, c) > cfg.startRadius + 2) break
    }
    // Confirm a real early blueprint and its separate doorway fit at the landing.
    const canBuild = queue.some((center) => {
      if (distance(center, c) > 8) return false
      const def = defs.mill
      const points = [...def.footprint, ...def.entrances].map((d) => offset(center, d))
      if (
        !points.every(
          (p) =>
            inBounds(w, p) &&
            distance(p, door) > 0 &&
            seen.has(index(w, p)) &&
            land(p) &&
            w.tiles[index(w, p)].slope <= def.slope
        )
      )
        return false
      const heights = points.slice(0, def.footprint.length).map((p) => w.tiles[index(w, p)].height)
      return Math.max(...heights) - Math.min(...heights) <= def.rise
    })
    if (!canBuild) problem(label + '沒有可放置鋸木廠與獨立入口的空地', door)
    if (space < 14) problem(label + '入口周圍水域、陡坡或障礙阻斷發展空間', door)
    if (!timber || !stone) problem(label + '搬運路線無法接近' + (!timber ? '木材' : '石材'), door)
  }
  let remote = 0,
    first: Cell | undefined
  const nodes = new Set<number>()
  for (const site of sites) {
    const { id, capacity, kind } = site,
      t = w.tiles[id]
    if (
      !t ||
      !Number.isSafeInteger(id) ||
      nodes.has(id) ||
      !Number.isSafeInteger(capacity) ||
      capacity < 1 ||
      capacity > 1000000
    ) {
      problem('資源數量或編號異常', t)
      continue
    }
    nodes.add(id)
    if (kind === 'fish') {
      if (t.terrain !== 'water') problem('魚群必須位於水域', t)
      else if (!neighbors(w, t).some((p) => access.has(index(w, p)))) {
        remote++
        first ??= t
      }
    } else if (!['rock', 'mountain'].includes(t.terrain)) problem('礦床需要岩石、山脈或雪地', t)
  }
  if (remote) problem(remote + ' 處魚群沒有首座城鎮可抵達的岸線', first, 'warning')
  for (const [id, r] of w.resources) {
    if (
      !inBounds(w, r) ||
      index(w, r) !== id ||
      r.id !== id ||
      w.tiles[id].terrain === 'water' ||
      !Number.isSafeInteger(r.amount) ||
      r.amount < 1 ||
      r.amount > 1000000
    )
      problem('地表資源位置或數量錯誤', r)
  }
  for (let i = 0; i < w.tiles.length; i++) {
    const t = w.tiles[i]
    if (
      !inBounds(w, t) ||
      index(w, t) !== i ||
      !Number.isFinite(t.elevation) ||
      t.elevation < -20 ||
      t.elevation > 100 ||
      !Number.isFinite(t.moisture) ||
      t.moisture < 0 ||
      t.moisture > 1 ||
      base[cover[i]] !== t.terrain ||
      (t.owner !== null && t.owner !== 1) ||
      (t.terrain === 'water' ? t.owner !== null : t.elevation <= 0)
    ) {
      problem('格點地形或領土不合法', t)
      break
    }
  }
  return issues
}
