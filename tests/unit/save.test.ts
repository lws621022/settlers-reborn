import { describe, expect, test } from 'vitest'
import { FixedClock } from '../../src/core/clock'
import { capture, snapshot } from '../../src/save/snapshot'
import { digest, canonical } from '../../src/save/checksum'
import { decode, serialize, seal } from '../../src/save/codec'
import { migrate, type Migration } from '../../src/save/migration'
import { AutoTimer, SaveManager } from '../../src/save/manager'
import { fileLimit, type SimulationState } from '../../src/save/schema'
import { restore } from '../../src/save/restore'
import { run, startGame } from '../../scripts/save-scenario'
import { compare, roundTrip, replay } from '../../scripts/save-replay'

describe('schema 2 · 世界切換', () => {
  test.each([1, 2])(
    'A 新地圖與生成器 %i，恢復不重發開局物資',
    async (version) => {
      const a = startGame(20, version),
        b = await roundTrip(startGame(20, version))
      await compare(a, b)
      run(a, 140)
      run(b, 140)
      await compare(a, b)
      a.crew.destroy()
      b.crew.destroy()
    },
    30000
  )

  test('B–K、M 逐階段驗證工作狀態與多次銷毀重建', async () => {
    let b = startGame()
    const a = startGame()
    const hits = new Set<string>()
    for (const tick of [16, 147, 370, 388, 661, 1164, 1318, 2246, 4982, 5478, 5677]) {
      run(a, tick - a.crew.tick)
      run(b, tick - b.crew.tick)
      const s = b.crew,
        l = s.logistics!
      if (s.workers.some((w) => w.next && w.progress > 0)) hits.add('Moving')
      if (s.workers.some((w) => w.passing)) hits.add('Passing')
      if (s.workers.some((w) => w.cargo && w.state === 'Moving')) hits.add('Carrying')
      for (const w of s.workers) if (w.jobId && w.state === 'Working') hits.add(s.jobs.all.get(w.jobId)!.task.kind)
      for (const site of l.construction.sites.values()) hits.add(site.state)
      if (Array.from(l.production.plants.values()).some((p) => p.progress > 0)) hits.add('Batch')
      if (l.cultivation!.trees.size) hits.add('Tree')
      if ([...s.changes.fields.values()].some((f) => f.stage === 'growing')) hits.add('Growing')
      if (l.population!.remaining) hits.add('Home')
      if (l.population!.checkpoint().transferring.length) hits.add('Changing')
      b = await roundTrip(b)
      await compare(a, b)
    }
    expect([...hits]).toEqual(
      expect.arrayContaining([
        'Moving',
        'Passing',
        'pickup',
        'deliver',
        'Carrying',
        'WaitingMaterials',
        'Building',
        'Batch',
        'Tree',
        'Growing',
        'reap',
        'Home',
        'Changing',
        'transfer',
      ])
    )
    a.crew.destroy()
    b.crew.destroy()
  }, 90000)

  test('D 一次僅處理一筆，跨讀檔保留 FIFO、請求流水號與載重預查用途', async () => {
    const a = startGame(100, 2, 1)
    let b = startGame(100, 2, 1)
    for (const tick of [6, 391]) {
      run(a, tick - a.crew.tick)
      run(b, tick - b.crew.tick)
      const q = b.crew.routes.checkpoint()
      expect(q.queue.fifo.length).toBeGreaterThan(0)
      if (tick === 6) expect(q.pending.length).toBeGreaterThan(0)
      else expect(q.probes.length).toBeGreaterThan(0)
      b = await roundTrip(b)
      await compare(a, b)
    }
    run(a, 400)
    run(b, 400)
    await compare(a, b)
    a.crew.destroy()
    b.crew.destroy()
  }, 30000)

  test('L 保留餘數、變速、路障、地形改動、暫停工地與暫停時的指令', async () => {
    const a = startGame()
    run(a, 210)
    const { crew: s, simulation: sim } = a
    const p = sim.world.tiles.find(
      (t) =>
        t.terrain === 'grass' &&
        !s.changes.buildingAt(t) &&
        !t.owner &&
        !sim.world.resources.has(t.row * 128 + t.col)
    )!
    s.changes.setElevation(p, p.height + 0.01)
    s.changes.setOwner(p, 1)
    s.changes.setBarrier(p, true)
    s.logistics!.construction.request(2, 'pause')
    run(a, 1)
    expect(s.logistics!.construction.sites.get(2)?.paused).toBe(true)
    sim.advance(0.013)
    s.order(s.workers[0], { kind: 'return', buildingId: 1 })
    s.logistics!.population!.target('quarrier', 1)
    for (const speed of [0, 1, 2, 4] as const) {
      sim.speed = speed
      const b = await roundTrip(restore(capture(a)))
      expect(b.simulation.speed).toBe(speed)
      await compare(a, b)
      sim.advance(0.079)
      b.simulation.advance(0.079)
      await compare(a, b)
      b.crew.destroy()
    }
    a.crew.destroy()
  }, 30000)

  test('帶貨取消、舊來源與新預約跨讀檔後不重發、不抹除貨物', async () => {
    const a = startGame()
    run(a, 388)
    const shipping = a.crew.logistics!.shipping
    const load = [...shipping.active.values()].find(t => t.worker.cargo && t.phase !== 'checking')!
    const cargo = { ...load.worker.cargo! }
    a.crew.logistics!.cancel(load.id)
    let b = await roundTrip(restore(capture(a)))
    for (const game of [a, b]) {
      run(game, 1)
      const l = game.crew.logistics!
      expect(l.shipping.active.has(load.id)).toBe(false)
      expect(game.crew.workers.find(w => w.id === load.worker.id)?.cargo).toEqual(cargo)
      l.shipping.audit()
    }
    b = await roundTrip(b)
    await compare(a, b)
    run(a, 1200)
    run(b, 1200)
    await compare(a, b)
    expect(b.crew.logistics!.shipping.completed).toBeGreaterThan(0)
    a.crew.destroy()
    b.crew.destroy()
  }, 30000)

  test('連續世界對照，重建後再下指令追蹤 10000 tick', async () => {
    const result = await replay()
    expect(result.checks.map((r) => r.offset)).toEqual([0, 1, 100, 1000, 10000])
    expect(result.checks.every((r) => r.continuous === r.restored)).toBe(true)
    expect(result.checks[4].bread).toBeGreaterThan(0)
  }, 90000)

  test('同步交易執行中拒絕存檔，純資料副本不共用原物件', () => {
    const clock = new FixedClock()
    clock.advance(0.05, () => expect(() => clock.checkpoint()).toThrow())
    const a = startGame()
    const state = capture(a),
      old = canonical(state)
    run(a, 200)
    expect(canonical(state)).toBe(old)
    const b = restore(state)
    run(b, 200)
    expect(canonical(state)).toBe(old)
    expect(canonical(capture(a))).toBe(canonical(capture(b)))
    a.crew.destroy()
    b.crew.destroy()
  }, 20000)
})

describe('安全匯入', () => {
  test('N、O SHA-256、無效語法、大小與未支援的版本', async () => {
    const a = startGame()
    const d = snapshot(a, { name: '驗證', slot: 'manual' })
    const file = await seal(d)
    expect(file.checksum).toMatch(/^[0-9a-f]{64}$/)
    expect(await digest({ a: 1, b: 2 })).toBe(await digest({ b: 2, a: 1 }))
    expect(await digest([1, 2])).not.toBe(await digest([2, 1]))
    await expect(decode(serialize({ ...file, name: '破損' }))).rejects.toThrow('校驗')
    await expect(decode(serialize(file), '0'.repeat(64))).rejects.toThrow('已變更')
    await expect(decode('[')).rejects.toThrow('JSON')
    await expect(decode('{"schemaVersion":100}')).rejects.toThrow('較新')
    await expect(decode(serialize(await seal({ ...d, population: 42 })))).rejects.toThrow('摘要')
    await expect(new SaveManager().import({ size: fileLimit + 1 } as File)).rejects.toThrow('16 MiB')
    expect(() => canonical({ a: Infinity })).toThrow()
    a.crew.destroy()
  }, 20000)

  test('即使重新計算校驗仍拒絕越界、重號、錯誤引用、負庫存、孤立預約或破壞守恆', async () => {
    const a = startGame()
    run(a, 388)
    const d = snapshot(a, { slot: 'manual', name: '測試' })
    const original = await digest(d.state)
    const attacks: Array<(s: SimulationState) => void> = [
      (s) => {
        s.world.width = 1
      },
      (s) => {
        s.crew.workers[0].cell.row = 128
      },
      (s) => {
        s.crew.workers[0] = { ...s.crew.workers[0], id: s.crew.workers[1].id }
      },
      (s) => {
        s.crew.workers[0].jobId = 999999
      },
      (s) => {
        s.logistics.ports[0].stock.log = -1
      },
      (s) => {
        s.logistics.ports[0].stock.stone++
      },
      (s) => {
        s.logistics.population!.added++
      },
      (s) => {
        s.logistics.shipping.active[0].store = 999999
      },
      (s) => {
        s.logistics.ports[0].receipts.push([99999, { kind: 'log', amount: 1 }])
      },
      (s) => {
        s.world.buildings[0].footprint.pop()
      },
      (s) => {
        s.logistics.construction.sites.pop()
      },
      (s) => {
        s.logistics.population!.homes.push([99, { remaining: 20, next: 1000 }])
      },
      (s) => {
        s.logistics.population!.serial = 10
      },
      (s) => {
        s.logistics.ports[0].id = 123456
      },
      (s) => {
        s.crew.routes.queue.fifo.length = 0
        s.crew.routes.requested++
      },
      (s) => {
        Object.assign(s.crew.workers[0], { script: 'unknown' })
      },
    ]
    for (const mutate of attacks) {
      const state = structuredClone(d.state)
      mutate(state)
      const file = await decode(serialize(await seal({ ...d, state })))
      expect(() => restore(file.state)).toThrow()
    }
    expect(await digest(capture(a))).toBe(original)
    a.crew.destroy()
  }, 60000)

  test('遷移僅操作副本，嚴格逐版且最終重新驗證，途中失敗仍保留來源', () => {
    const initial = { schemaVersion: 1, nested: { log: 2 } }
    const steps = new Map<number, Migration>([
      [
        1,
        (obj) => {
          ;(obj as typeof initial).nested.log++
          return { ...obj, schemaVersion: 2 }
        },
      ],
      [2, (obj) => ({ ...obj, schemaVersion: 3 })],
    ])
    expect(migrate(initial, (x) => x, steps, 3)).toEqual({ schemaVersion: 3, nested: { log: 3 } })
    expect(() =>
      migrate(
        initial,
        () => {
          throw Error('invalid')
        },
        steps,
        3
      )
    ).toThrow('invalid')
    expect(() => migrate(initial, (x) => x, steps, 4)).toThrow()
    steps.set(2, () => ({ schemaVersion: 5 }))
    expect(() => migrate(initial, (x) => x, steps, 3)).toThrow('遷移')
    expect(initial).toEqual({ schemaVersion: 1, nested: { log: 2 } })
  })

  test('R 自動備份只看有效遊玩時間，切換速度不影響截止時間', () => {
    const auto = new AutoTimer()
    expect(auto.minutes).toBe(5)
    expect(auto.advance(450000, false)).toBe(false)
    expect(auto.advance(299999, true)).toBe(false)
    expect(auto.advance(1, true)).toBe(true)
    for (const n of [0, 1, 5, 10, 15]) {
      auto.set(n)
      expect(auto.advance(n ? 60000 * n : 1000000, true)).toBe(n > 0)
    }
  })
})
