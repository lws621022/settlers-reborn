import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { defaults, regions, sizes, normal, type Region } from '../../src/world/atlas'
import { distance, index, neighbors } from '../../src/world/hex'
import { generateRegion } from '../../src/world/regions'
import { MapEditor, type Brush } from '../../src/world/editor'
import { validateMap } from '../../src/world/validate-map'
import { startRegion } from '../../src/simulation/expedition'
import { exportMap, importMap } from '../../src/world/map-file'
import { capture, snapshot } from '../../src/save/snapshot'
import { restore } from '../../src/save/restore'
import { decode, seal, serialize } from '../../src/save/codec'
import { digest } from '../../src/save/checksum'
import { Pathfinder } from '../../src/navigation/pathfinder'
import { drainage } from '../../src/world/drainage'
import { Projection } from '../../src/view/projection'
import { WorldChanges } from '../../src/world/changes'
import { MovementPolicy } from '../../src/navigation/policy'

const settings = { ...defaults, size: 64 }
const info = { name: '日影河', author: '聚落工坊', createdAt: '2026-12-01T00:00:00.000Z' }
const brush: Brush = { radius: 0, amount: 10, player: 1, surface: 'grass', tool: 'terrain' }
const errors = (w: ReturnType<typeof generateRegion>) => validateMap(w).filter((i) => i.level === 'error')
const regular = { ...normal, population: 20, supplies: {} }

describe('生成器 4', () => {
  it('A · 相同設定的完整地圖與校驗一致，八個起點只啟用首位', async () => {
    const p = { ...settings, players: 8 }
    const a = generateRegion(p),
      b = generateRegion(p)
    expect(await exportMap(a, info)).toBe(await exportMap(b, info))
    expect(a.atlas.starts.length).toBe(8)
    expect(errors(a)).toEqual([])
    const g = startRegion(a, regular)
    expect(g.simulation.world.buildings).toHaveLength(1)
    expect(g.crew.workers.every((w) => w.owner === 1)).toBe(true)
    g.crew.destroy()
  })
  for (const type of Object.keys(regions) as Region[])
    it(
      'B · ' + regions[type] + '四種尺寸可用',
      () => {
        const cover = new Set<string>()
        for (const size of sizes) {
          const w = generateRegion({ ...defaults, size, type })
          expect(w.tiles.length).toBe(size * size)
          expect(errors(w)).toEqual([])
          for (const k of w.atlas.cover) cover.add(k)
        }
        expect(cover.has('deep')).toBe(true)
        expect(cover.has('river')).toBe(true)
        if (type === 'alpine') expect(cover.has('snow')).toBe(true)
        if (type === 'desert') expect(cover.has('oasis') && cover.has('desert')).toBe(true)
      },
      90000
    )
  it('C · 蓄水盆地和支流相連，下游不升高，陸行者不能涉水', () => {
    const w = generateRegion(settings)
    const n = w.tiles.length
    const relief = Float64Array.from(w.tiles, (t) =>
      t.row === 18 && t.col === 29 ? -4 : Math.min(t.row, 63 - t.row) + Math.abs(t.col - 29)
    )
    const d = drainage(w, relief, new Uint8Array(n), 50)
    expect(d.lake[18 * 64 + 29]).toBe(1)
    const policy = new MovementPolicy(new WorldChanges(w))
    let streams = 0
    for (const [i, t] of w.tiles.entries()) {
      if (t.terrain === 'water') expect(policy.canStand(t)).toBe(false)
      if (!d.stream[i]) continue
      streams++
      const to = d.parent[i]
      expect(distance(t, w.tiles[to])).toBe(1)
      expect(d.level[to]).toBeLessThanOrEqual(d.level[i])
      expect(d.stream[to] || d.lake[to] || d.sea[to]).toBeTruthy()
    }
    expect(streams).toBeGreaterThan(0)
  })
})
describe('地圖草稿', () => {
  it('D/E · 連續畫筆逐格更新投影、工作位置與捷徑，復原重做以筆劃為單位', () => {
    const w = generateRegion(settings),
      e = new MapEditor(w),
      map = new Projection(w)
    const c = w.atlas.starts[0],
      to = neighbors(w, c)[1]
    const pf = new Pathfinder(e.changes)
    const req = { start: c, target: to }
    const old = map.center(to),
      other = map.centers[0]
    const touched: number[] = []
    e.changes.subscribe(({ ids }) => {
      map.refresh(ids)
      touched.push(...ids)
    })
    expect(pf.find(req).path?.cells.length).toBe(2)
    expect(pf.find(req).hit).toBe(true)
    e.paint(to, { ...brush, tool: 'water', surface: 'deep' })
    e.paint({ col: to.col + 3, row: to.row }, { ...brush, tool: 'water', surface: 'deep' })
    e.finish()
    expect(w.atlas.cover.slice(index(w, to), index(w, to) + 4)).toEqual(Array(4).fill('deep'))
    expect(w.resources.has(index(w, to) + 3)).toBe(false)
    expect(touched.length).toBeLessThan(40)
    expect(map.center(to).y).not.toBe(old.y)
    expect(map.centers[0]).toBe(other)
    expect(pf.find(req).path).toBeNull()
    e.undo()
    expect(map.center(to)).toEqual(old)
    expect(pf.find(req).path?.cells.length).toBe(2)
    e.redo()
    expect(pf.find(req).path).toBeNull()
    pf.destroy()
  })
  it('F · 入口、木石、領土、起點間距、邊界和礦床限制，魚群警告', () => {
    const w = generateRegion(settings),
      e = new MapEditor(w),
      c = w.atlas.starts[0]
    const draw = (tool: Brush['tool'], col = 32, row = 32, player = 1) => {
      e.paint({ col, row }, { ...brush, tool, player })
      e.finish()
    }
    draw('tree', 32, 34)
    expect(errors(w).some((i) => i.message.includes('入口'))).toBe(true)
    expect(() => startRegion(w, regular)).toThrow()
    e.undo()
    draw('release')
    expect(errors(w).length).toBeGreaterThan(0)
    e.undo()
    draw('start', 31, 32, 2)
    expect(errors(w).some((i) => i.message.includes('太近'))).toBe(true)
    e.undo()
    draw('start', 0, 0)
    expect(errors(w).length).toBeGreaterThan(0)
    e.undo()
    draw('ironOre')
    expect(errors(w).some((i) => i.message.includes('礦床'))).toBe(true)
    e.undo()
    draw('fish', 0, 0)
    expect(validateMap(w).some((i) => i.level === 'warning')).toBe(true)
    for (const r of [...w.resources.values()])
      if (r.kind === 'tree' && distance(r, c) < 14) draw('erase', r.col, r.row)
    expect(errors(w).some((i) => i.message.includes('木材'))).toBe(true)
  })
  it('G/H · 自訂地圖無損往返，拒絕損壞與重算校驗的越界資料', async () => {
    const w = generateRegion(settings),
      e = new MapEditor(w)
    e.paint({ col: 34, row: 33 }, { ...brush, tool: 'landmark' })
    e.finish()
    const text = await exportMap(w, info)
    const { draft, info: meta } = await importMap(text)
    expect(await exportMap(draft, meta)).toBe(text)
    expect(draft.tiles).toEqual(w.tiles)
    const { checksum, ...data } = JSON.parse(text)
    await expect(importMap(text.replace('日影河', '西川'))).rejects.toThrow('校驗')
    data.resources[0][0] = 4096
    await expect(importMap(JSON.stringify({ ...data, checksum: await digest(data) }))).rejects.toThrow('座標')
    expect(await exportMap(w, info)).toBe(text)
  })
})
describe('遊戲存檔格式 3', () => {
  for (const [file, version] of [
    ['demo', 1],
    ['industry', 2],
  ] as const)
    it(
      'I · 讀取正式格式 ' + version + ' 並可續跑',
      async () => {
        const text = await readFile('docs/' + file + '.settlers.json', 'utf8')
        const raw = JSON.parse(text),
          save = await decode(text)
        expect(raw.schemaVersion).toBe(version)
        expect(save.schemaVersion).toBe(5)
        const g = restore(save.state)
        expect(g.crew.tick).toBe(raw.tick)
        expect(g.simulation.world.seed).toBe(raw.seed)
        g.simulation.speed = 1
        g.simulation.advance(0.05)
        expect(g.crew.tick).toBe(raw.tick + 1)
        g.crew.destroy()
      },
      60000
    )
  it('自由建設補給入帳，讀檔不重發且不影響原草稿', async () => {
    const w = generateRegion(settings)
    const g = startRegion(w, {
      free: true,
      unlimited: true,
      fast: true,
      outside: true,
      population: 33,
      supplies: { log: 12 },
    })
    expect(g.crew.workers.length).toBe(33)
    for (let i = 0; i < 60; i++) g.simulation.advance(0.05)
    expect(w.buildings.length).toBe(0)
    const a = g.simulation.world.atlas!
    expect(a.grants.stone).toBeGreaterThan(0)
    const serialized = serialize(await seal(snapshot(g, { slot: 'manual', name: '新地圖' })))
    const h = restore((await decode(serialized)).state)
    for (let i = 0; i < 25; i++) {
      g.simulation.advance(0.05)
      h.simulation.advance(0.05)
    }
    expect(await digest(capture(h))).toBe(await digest(capture(g)))
    const bad = capture(g)
    bad.world.atlas!.grants.stone!++
    expect(() => restore(bad)).toThrow()
    expect(() => new MapEditor(g.simulation.world as typeof w)).toThrow()
    g.crew.destroy()
    h.crew.destroy()
  }, 60000)
})

it('一般模式隔離自訂供給，領外施工仍需真實備料與建築工', () => {
  const w = generateRegion({ ...defaults, size: 128 })
  const e = new MapEditor(w)
  e.paint({ col: 64, row: 57 }, { ...brush, tool: 'release', radius: 2 })
  e.finish()
  const p = { col: 64, row: 57 }
  const opening = { ...regular, fast: true, outside: true, unlimited: true, supplies: { log: 88, stone: 22 } }
  const ordinary = startRegion(w, opening)
  const con = ordinary.crew.logistics!.construction
  expect(con.preview('mill', p).reason).toContain('領土')
  expect(ordinary.simulation.world.atlas?.mode).toEqual(normal)
  expect(ordinary.crew.logistics!.stores[0].stock.log).not.toBe(88)
  ordinary.crew.destroy()
  const g = startRegion(w, { ...opening, free: true })
  const l = g.crew.logistics!
  const location = w.tiles.find((t) => distance(t, p) <= 1 && !l.construction.preview('mill', t).reason)
  expect(location).toBeDefined()
  l.construction.place('mill', location!)
  g.simulation.advance(0.05)
  expect(l.construction.completed).toBe(0)
  let sawMaterials = false
  for (let i = 0; i < 3000 && !l.construction.completed; i++) {
    g.simulation.advance(0.05)
    if (l.shipping.completed > 0 && !l.construction.completed) sawMaterials = true
  }
  expect(sawMaterials).toBe(true)
  expect(l.construction.completed).toBe(1)
  expect(l.ledger.built.log).toBe(6)
  expect(l.ledger.built.stone).toBe(4)
  l.ledger.verify(false)
  const copy = restore(capture(g))
  copy.crew.destroy()
  g.crew.destroy()
}, 60000)

it('海岸、礦床、平滑、領土、起點刪除與物件撤銷均可持久化', async () => {
  const w = generateRegion(settings),
    e = new MapEditor(w),
    c = { col: 25, row: 31 },
    id = index(w, c)
  const draw = (changes: Partial<Brush>) => {
    e.paint(c, { ...brush, ...changes })
    e.finish()
  }
  draw({ tool: 'terrain', surface: 'rock' })
  draw({ tool: 'coal', amount: 88 })
  draw({ tool: 'raise' })
  expect(w.tiles[id].elevation).toBe(7.5)
  draw({ tool: 'smooth' })
  expect(w.tiles[id].elevation).toBeLessThan(7.5)
  expect(e.site(id)?.capacity).toBe(88)
  draw({ tool: 'water', surface: 'lake' })
  expect(e.site(id)).toBeUndefined()
  draw({ tool: 'fish', amount: 7 })
  expect(e.site(id)?.kind).toBe('fish')
  draw({ tool: 'erase' })
  e.undo()
  expect(e.site(id)?.capacity).toBe(7)
  draw({ tool: 'start', player: 2 })
  expect(errors(w).length).toBeGreaterThan(0)
  e.removeStart(2)
  expect(errors(w)).toEqual([])
  const saved = await importMap(await exportMap(w, info)),
    game = startRegion(saved.draft, regular)
  const node = game.crew.logistics!.industry.state.nodes.find((d) => d.id === id)
  expect(node).toMatchObject({ kind: 'fish', capacity: 7, known: true })
  const bad = capture(game)
  bad.world.tiles[id][0] = 'grass'
  expect(() => restore(bad)).toThrow('地貌')
  game.crew.destroy()
})
