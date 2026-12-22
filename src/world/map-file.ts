import { z } from 'zod'
import { digest } from '../save/checksum'
import { empty, surfaceList, tile, base, type DraftWorld } from './atlas'
import { settingsSchema, mapLists } from './map-schema'
import { slopeAt } from './terrain'

const meta = z.strictObject({
  name: z.string().trim().min(1).max(60),
  author: z.string().trim().max(60),
  createdAt: z.iso.datetime(),
})
export type Metadata = z.infer<typeof meta>
export const mapLimit = 24 * 1024 * 1024
function checkSize(s: string) {
  if (s.length > mapLimit || new TextEncoder().encode(s).length > mapLimit) throw Error('地圖超過 24 MiB')
}
export async function exportMap(w: DraftWorld, info: Metadata) {
  if (w.buildings.length) throw Error('遊戲進度不能轉成地圖')
  const { cover, settings, starts, sites, landmarks } = w.atlas
  const data = {
    format: 'SettlersRebornMap',
    formatVersion: 1,
    generatorVersion: 4,
    ...meta.parse(info),
    settings,
    starts,
    sites,
    landmarks,
    tiles: w.tiles.map((t, i) => [surfaceList.indexOf(cover[i]), t.elevation, t.moisture, t.owner ?? 0]),
    resources: [...w.resources.values()].sort((a, b) => a.id - b.id).map((r) => [r.id, r.kind, r.amount]),
  }
  const text = JSON.stringify({ ...data, checksum: await digest(data) })
  checkSize(text)
  return text
}

/** Build only a detached candidate. Metadata and implicit tile coordinates never reference a session. */
export async function importMap(text: string) {
  checkSize(text)
  let raw
  try {
    raw = JSON.parse(text)
  } catch {
    throw Error('無法解析地圖 JSON')
  }
  if (!raw || raw.format !== 'SettlersRebornMap' || raw.formatVersion !== 1 || raw.generatorVersion !== 4)
    throw Error('不支援的地圖格式')
  const { checksum, ...data } = raw
  if (typeof checksum !== 'string' || (await digest(data)) !== checksum) throw Error('地圖校驗失敗')
  const { name, author, createdAt } = meta.parse({
    name: data.name,
    author: data.author,
    createdAt: data.createdAt,
  })
  const settings = settingsSchema.parse(data.settings),
    size = settings.size,
    n = size ** 2
  const lists = z
    .strictObject(mapLists(size))
    .parse({ starts: data.starts, sites: data.sites, landmarks: data.landmarks })
  if (
    lists.starts.length !== settings.players ||
    new Set(lists.landmarks).size !== lists.landmarks.length ||
    lists.sites.some((s, i) => i > 0 && lists.sites[i - 1].id >= s.id)
  )
    throw Error('地圖物件編號或數量異常')
  const w = empty(settings)
  Object.assign(w.atlas, lists)
  if (
    !Array.isArray(data.tiles) ||
    data.tiles.length !== n ||
    !Array.isArray(data.resources) ||
    data.resources.length > n
  )
    throw Error('地圖尺寸不符')
  for (let i = 0; i < n; i++) {
    const entry = data.tiles[i]
    if (!Array.isArray(entry) || entry.length !== 4) throw Error('地形資料損壞')
    const [code, h, m, owner] = entry,
      k = surfaceList[code]
    if (
      !Number.isInteger(code) ||
      !k ||
      !Number.isFinite(h) ||
      h < -20 ||
      h > 100 ||
      !Number.isFinite(m) ||
      m < 0 ||
      m > 1 ||
      (owner !== 1 && owner !== 0) ||
      (base[k] === 'water' ? owner !== 0 : h <= 0)
    )
      throw Error('地形數值不合法')
    w.atlas.cover.push(k)
    w.tiles.push(tile(i, size, k, h, m, !!owner))
  }
  for (const entry of data.resources) {
    if (!Array.isArray(entry) || entry.length !== 3) throw Error('資源資料損壞')
    const [id, kind, amount] = entry
    if (
      !Number.isInteger(id) ||
      !w.tiles[id] ||
      w.resources.has(id) ||
      !['tree', 'stone'].includes(kind) ||
      !Number.isSafeInteger(amount) ||
      amount < 1 ||
      amount > 1000000 ||
      w.tiles[id].terrain === 'water'
    )
      throw Error('地表資源座標或數值不合法')
    w.resources.set(id, { id, kind, amount, col: id % size, row: Math.floor(id / size) })
  }
  for (const t of w.tiles) t.slope = slopeAt(w, t)
  return { draft: w, info: { name, author, createdAt } }
}
