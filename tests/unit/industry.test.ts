import { readFileSync } from 'node:fs'
import { test, expect } from 'vitest'
import { basin, industryOrders } from '../../scripts/industry-scenario'
import { run } from '../../scripts/save-scenario'
import { compare, roundTrip } from '../../scripts/save-replay'
import { capture } from '../../src/save/snapshot'
import { restore } from '../../src/save/restore'
import { decode } from '../../src/save/codec'
import { digest } from '../../src/save/checksum'
import { Warehouse, quantities } from '../../src/simulation/logistics/inventory'
import { Allocation } from '../../src/simulation/logistics/allocation'
import { blueprint } from '../../src/simulation/construction/placement'
import { distance, index } from '../../src/world/hex'
import { recipes } from '../../src/simulation/economy/recipes'
import type { Game } from '../../src/save/schema'

const original = () => readFileSync('docs/demo.settlers.json', 'utf8')
const point = { col: 59, row: 58 }
const town = () => basin()
function advance(g: Game, target: number) {
  while (g.crew.tick < target) {
    g.simulation.advance(0.05)
    industryOrders(g)
  }
}

test('O · 匯入真實格式 1，維持世界、任務、舊數量、人口與預約且不重發物資', async () => {
  const text = original(),
    v1 = JSON.parse(text),
    m = await decode(text)
  expect(v1.schemaVersion).toBe(1)
  expect(m.schemaVersion).toBe(2)
  const { checksum, ...payload } = m
  expect(checksum).toBe(await digest(payload))
  for (const key of ['world', 'clock', 'crew'] as const)
    expect(await digest(m.state[key])).toBe(await digest(v1.state[key]))
  const g = restore(m.state)
  const l = g.crew.logistics!,
    old = v1.state.logistics
  expect(l.population!.counts().miner).toBe(0)
  expect(l.industry.state.nodes.length).toBeGreaterThan(0)
  expect(l.shipping.checkpoint().active).toEqual(old.shipping.active)
  expect(l.production.checkpoint()).toEqual(old.production)
  for (const [i, port] of l.ports.entries()) {
    expect(port.stock).toEqual(quantities(old.ports[i].stock))
    expect(port.limit).toEqual(quantities(old.ports[i].limit))
    expect([...port.receipts]).toEqual(old.ports[i].receipts)
    expect([...port.withdrawals]).toEqual(old.ports[i].withdrawals)
    expect(port.accepted.has('fish')).toBe(true)
  }
  for (const [i, site] of l.construction.checkpoint().sites.entries()) {
    expect(site.paid).toEqual(quantities(old.construction.sites[i].paid))
    expect(site.work).toBe(old.construction.sites[i].work)
  }
  expect(l.ledger.initial).toEqual(quantities(old.ledger.initial))
  const walking = g.simulation.world.tiles.find(
    (t) => t.owner === 1 && g.crew.jobs.policy.canStand(t) && !l.entrance(t)
  )!
  expect(l.industry.request(walking)).toBe(true)
  run(g, 100)
  expect(l.industry.state.surveys).toHaveLength(1)
  l.ledger.verify()
  l.shipping.audit()
  l.population!.verify()
  expect(original()).toBe(text)
  g.crew.destroy()
}, 60000)

test('R · 舊檔即使重算校驗，偽造欄位或帳本仍拒絕，現有遊戲完整保留', async () => {
  const g = town(),
    before = await digest(capture(g)),
    text = original()
  for (const change of ['stock', 'role', 'receipt', 'new', 'hash']) {
    const { checksum, ...data } = JSON.parse(text)
    const l = data.state.logistics
    if (change === 'stock') l.ports[0].stock.iron++
    if (change === 'role') data.state.crew.workers[0].profession = 'miner'
    if (change === 'receipt') l.ports[0].receipts.push([999999, { kind: 'log', amount: 1 }])
    if (change === 'new') l.ledger.initial.gold = 0
    await expect(
      decode(
        JSON.stringify({ ...data, checksum: change === 'hash' ? checksum.slice(2) : await digest(data) })
      )
    ).rejects.toThrow()
  }
  expect(await digest(capture(g))).toBe(before)
  expect(original()).toBe(text)
  g.crew.destroy()
}, 60000)

test('A/B · 只有合法位置、真實到崗和工時能揭露地下礦藏，無庫存產出', async () => {
  let g = town()
  const l = g.crew.logistics!,
    m = { col: 59, row: 59 }
  expect(l.construction.preview('coalMine', m).reason).not.toBe('')
  expect(l.industry.request({ col: 53, row: 66 })).toBe(false)
  expect(l.industry.request(point)).toBe(true)
  expect(l.industry.state.surveys).toHaveLength(0)
  g = await roundTrip(g)
  const next = g.crew.logistics!,
    survey = next.industry
  next.population!.target('general', 0)
  run(g, 15)
  expect(survey.state.nodes.some((d) => d.kind === 'coal' && d.known)).toBe(false)
  run(g, 800)
  expect(survey.state.surveys[0].done).toBe(true)
  expect(survey.state.nodes.some((d) => d.kind === 'coal' && d.known)).toBe(true)
  expect(next.ledger.balance('coal').actual).toBe(0)
  expect(next.construction.preview('ironMine', { col: 68, row: 69 }).reason).not.toBe('')
  expect(next.construction.preview('fishery', { col: 68, row: 69 }).reason).not.toBe('')
  expect(survey.state.nodes.some((d) => d.extracted)).toBe(false)
  g.crew.destroy()
}, 45000)

test('C–K、M、P、Q · 實際運輸，工作中序列化，重建後續跑全鏈', async () => {
  const a = town()
  let b = town()
  const stages = new Set<string>()
  let shippedFish = false,
    switched = false
  for (let i = 1; i <= 22000; i++) {
    advance(a, i)
    advance(b, i)
    const l = a.crew.logistics!
    if (i % 10 === 0) {
      if (l.stores.some((p) => p.stock.fish > 0)) shippedFish = true
      for (const p of l.production.plants.values()) {
        if (
          !p.progress ||
          !['fisher', 'keeper', 'miner', 'smelter', 'armourer'].includes(p.recipe.role) ||
          stages.has(p.recipe.role)
        )
          continue
        if (p.recipe.role === 'fisher') {
          const node = l.industry.state.nodes.find((d) => d.claims.some((j) => p.site.jobs.has(j)))
          expect(node?.kind).toBe('fish')
          const w = a.crew.workers.find((w) => p.site.operators.has(w.id))!
          expect(distance(w.cell, node!)).toBe(1)
          expect(a.simulation.world.tiles[index(a.simulation.world, w.cell)].terrain).not.toBe('water')
        }
        stages.add(p.recipe.role)
        b = await roundTrip(b)
        await compare(a, b)
      }
    }
    if (!switched && l.ledger.processed.bow) {
      switched = true
      await compare(a, b)
    }
  }
  await compare(a, b)
  const l = a.crew.logistics!
  expect(shippedFish).toBe(true)
  expect(switched).toBe(true)
  expect(stages.size).toBe(5)
  expect(l.ledger.external).toEqual(quantities())
  expect(l.ledger.processed.pickaxe).toBeGreaterThan(l.ledger.initial.iron)
  for (const k of [
    'saw',
    'digCoal',
    'digGold',
    'digIron',
    'smeltIron',
    'smeltGold',
    'catchFish',
    'raisePig',
    'dress',
    'bake',
    'forgeSword',
    'makeBow',
  ]) {
    const line = l.ledger.cycles.get(k)!
    expect(line.count).toBeGreaterThan(0)
    for (const [item, n] of Object.entries(recipes[k].inputs))
      expect(line.used[item as keyof typeof line.used]).toBe(n * line.count)
  }
  expect(l.industry.state.nodes.some((d) => d.kind === 'fish' && d.renewed > 0)).toBe(true)
  expect(l.ledger.processed.meat).toBe(2 * l.ledger.ingredients.livestock)
  expect(l.ledger.processed.coal).toBe(4 * l.ledger.ingredients.bread)
  expect(l.ledger.processed.ironOre).toBe(2 * l.ledger.ingredients.meat)
  expect(l.ledger.processed.goldOre).toBe(l.ledger.ingredients.fish)
  expect(
    [...l.production.plants.values()].some((p) => p.recipe.condition === 'vein' && p.missingInputs > 0)
  ).toBe(true)
  a.crew.destroy()
  b.crew.destroy()
}, 180000)

test('L · 預約中的鐵錠不能再分給武器工坊，依實收與在途量調整煤炭分配', () => {
  const stock = new Warehouse(blueprint('depot', point, 1))
  const tool = new Warehouse(blueprint('smithy', point, 2), 2, 2, 'input')
  const weapon = new Warehouse(blueprint('armoury', point, 3), 2, 3, 'input')
  const policy = new Allocation([stock, tool, weapon])
  stock.stock.iron = 2
  policy.request('iron', 0, 0)
  policy.request('plank', 0, 2)
  policy.request('coal', 2, 3)
  policy.update()
  expect(policy.allowed(weapon, 'iron')).toBe(true)
  stock.reserveOut(1, 'iron')
  expect(policy.allowed(weapon, 'iron')).toBe(false)
  expect(policy.allowed(tool, 'iron')).toBe(true)
  expect(policy.allowed(weapon, 'plank')).toBe(false)
  policy.share(2, 'coal').sent = 2
  policy.share(3, 'coal').sent = 1
  expect(policy.compare(tool, weapon, 'coal')).toBeLessThan(0)
  tool.receipts.set(1, { kind: 'coal', amount: 1 })
  expect(policy.compare(tool, weapon, 'coal')).toBe(0)
})

test('G/N · 最後一批只可預約一次，缺糧、封路、取消、拆除、讀檔均保留帳本', async () => {
  const g = town()
  advance(g, 12000)
  const l = g.crew.logistics!,
    s = g.crew
  const mine = [...l.production.plants.values()].find((p) => p.recipe.id === 'digCoal')!
  const vein = l.industry.near(mine.site.building)[0]
  for (const id of mine.site.jobs) s.cancel(id)
  const last = structuredClone(capture(g))
  const remaining = vein.left
  // Limit the available balance only for this contention check. Never snapshot the fixture.
  vein.left = 4
  const first = { id: 999 } as Parameters<typeof l.industry.reserve>[1]
  expect(l.industry.reserve(mine, first)).toBe(true)
  expect(l.industry.reserve(mine, first)).toBe(false)
  expect(l.industry.reserve(mine, { ...first, id: 1000 })).toBe(false)
  l.industry.release({ ...first, task: { kind: 'move', cell: point } })
  vein.left = 0
  expect(l.industry.status(mine)).toBe('礦藏耗盡')
  vein.left = remaining
  last.logistics.industry.nodes.find((d) => d.id === vein.id)!.left++
  expect(() => restore(last)).toThrow()
  const transport = [...l.shipping.active.values()].find((t) => t.worker.cargo)
  expect(transport).toBeDefined()
  l.shipping.cancel(transport!.id)
  l.shipping.cancel(transport!.id)
  expect(transport!.worker.cargo).not.toBeNull()
  const entry = mine.site.building.entrances[0]
  s.changes.setBarrier(entry, true)
  expect(s.finder.policy('carrier').canStand(entry)).toBe(false)
  run(g, 80)
  s.changes.setBarrier(entry, false)
  l.shipping.audit()
  l.ledger.verify()
  l.industry.audit()
  const before = vein.left
  l.construction.request(mine.site.building.id, 'remove')
  run(g, 1)
  expect(l.production.plants.has(mine.site.building.id)).toBe(false)
  expect(vein.left).toBe(before)
  expect(vein.claims).toHaveLength(0)
  l.shipping.audit()
  l.ledger.verify()
  l.industry.audit()
  const copy = await roundTrip(g)
  copy.crew.destroy()
}, 90000)

test('M · 原料在途換線會撤銷收貨憑證，已取貨物保留在搬運工身上', async () => {
  const g = town()
  const l = g.crew.logistics!
  let switched = false
  while (g.crew.tick < 22000) {
    advance(g, g.crew.tick + 1)
    const p = l.production.plants.get(18)
    if (!p || p.switching) continue
    const leg = [...l.shipping.active.values()].find((t) => t.store === p.supply && t.worker.cargo)
    if (!leg) continue
    const { worker, id } = leg
    const cargo = structuredClone(worker.cargo)
    expect(p.supply.receipts.has(id)).toBe(true)
    l.production.request(18, 'recipe', p.recipe.id === 'makeBow' ? 'forgeSword' : 'makeBow')
    run(g, 1)
    expect(p.supply.receipts.has(id)).toBe(false)
    expect(l.shipping.active.has(id)).toBe(false)
    expect(worker.cargo).toEqual(cargo)
    l.shipping.audit()
    l.ledger.verify()
    const resumed = await roundTrip(g)
    run(resumed, 300)
    resumed.crew.logistics!.ledger.verify()
    resumed.crew.destroy()
    switched = true
    break
  }
  expect(switched).toBe(true)
}, 90000)

test('M · 武器成品滿倉時先保留舊原料與成品，等待退料狀態可存讀', async () => {
  const g = restore((await decode(readFileSync('docs/industry.settlers.json', 'utf8'))).state)
  const l = g.crew.logistics!
  const p = [...l.production.plants.values()].find((v) => v.recipe.id === 'makeBow')!
  const id = p.site.building.id
  expect(p.product.available).toBe(0)
  expect(p.supply.stock.plank).toBeGreaterThan(0)
  const before = [p.supply.stock.plank, p.product.stock.bow]
  l.production.request(id, 'recipe', 'forgeSword')
  run(g, 1)
  expect(p.switching).toBe('forgeSword')
  expect(p.supply.paused).toBe(true)
  expect([p.supply.stock.plank, p.product.stock.bow]).toEqual(before)
  const copy = await roundTrip(g)
  const after = copy.crew.logistics!
  const plant = after.production.plants.get(id)!
  expect(plant.switching).toBe('forgeSword')
  expect([plant.supply.stock.plank, plant.product.stock.bow]).toEqual(before)
  run(copy, 200)
  after.shipping.audit()
  after.ledger.verify()
  after.industry.audit()
  copy.crew.destroy()
}, 30000)

test('遭竄改的礦脈存量上限、探勘及工廠收貨限制須拒絕載入', async () => {
  const snapshot = await decode(readFileSync('docs/industry.settlers.json', 'utf8'))
  for (const k of ['capacity', 'survey', 'limit']) {
    const state = structuredClone(snapshot.state),
      l = state.logistics
    const d = l.industry.nodes.find((n) => n.kind === 'coal' && n.known)!
    if (k === 'capacity') {
      d.capacity++
      d.left++
    }
    if (k === 'survey') l.industry.surveys = []
    if (k === 'limit') l.ports.find((p) => p.port === 'input')!.limit.fish++
    expect(() => restore(state)).toThrow()
  }
}, 30000)
