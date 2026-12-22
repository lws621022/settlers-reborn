import { distance } from '../src/world/hex'
import { strict as assert } from 'node:assert'
import { readFile, writeFile } from 'node:fs/promises'
import { generateRegion } from '../src/world/regions'
import { defaults, sizes } from '../src/world/atlas'
import { validateMap } from '../src/world/validate-map'
import { exportMap, importMap } from '../src/world/map-file'
import { startRegion } from '../src/simulation/expedition'
import { snapshot, capture } from '../src/save/snapshot'
import { seal, serialize, decode } from '../src/save/codec'
import { restore } from '../src/save/restore'
import { digest } from '../src/save/checksum'
import { districtCrew } from './district-crew'
import { orders } from './atlas-sample'
import { industrySummary } from './industry-sample'

async function files() {
  const records = []
  for (const size of sizes) {
    const first = generateRegion({ ...defaults, size })
    const meta = { name: '新世界', author: 'Settlers Reborn', createdAt: '2026-12-21T00:00:00.000Z' }
    const text = await exportMap(first, meta)
    const { draft, info } = await importMap(text)
    assert.equal((await exportMap(draft, info)) === text, true)
    const problems = validateMap(draft)
    assert.equal(
      problems.some((i) => i.level === 'error'),
      false
    )
    const game = startRegion(draft, {
      population: 20,
      free: true,
      fast: true,
      outside: true,
      unlimited: true,
      supplies: { stone: 70 },
    })
    for (let i = 0; i < 120; i++) game.simulation.advance(0.05)
    const value = serialize(await seal(snapshot(game, { slot: 'manual', name: '世界存讀驗收' })))
    const loaded = restore((await decode(value)).state)
    for (let i = 0; i < 100; i++) {
      game.simulation.advance(0.05)
      loaded.simulation.advance(0.05)
    }
    const live = await digest(capture(game)),
      copy = await digest(capture(loaded))
    assert.equal(copy, live)
    const record = {
      size,
      mapBytes: Buffer.byteLength(text),
      saveBytes: Buffer.byteLength(value),
      warnings: problems.length,
      comparedAt: loaded.crew.tick,
      live,
      copy,
    }
    console.log(record)
    records.push(record)
    game.crew.destroy()
    loaded.crew.destroy()
  }
  return records
}
async function replay(group: string) {
  const input = JSON.parse(await readFile('docs/maps-' + group + '.json', 'utf8'))
  const records = []
  for (const row of input.samples) {
    const count = row.requested
    const game = startRegion(
      generateRegion({ ...defaults, seed: row.seed, size: row.size, forest: row.forest ?? defaults.forest }),
      {
        population: count,
        free: true,
        fast: true,
        outside: true,
        unlimited: true,
        supplies: { log: 100, stone: 100, plank: 90, iron: 16 },
      },
      count >= 100 ? districtCrew(count) : undefined
    )
    const s = game.crew
    s.onSample = orders(game)
    const l = s.logistics!,
      ship = l.shipping
    let lastDelivery = 0,
      completed = 0
    const placement: Record<string, number> = {}
    for (let i = 0; i < row.ticks; i++) {
      game.simulation.advance(0.05)
      if (s.tick === 321 && count === 1000) {
        const hall = s.changes.world.buildings[0],
          goal = { col: hall.col + 5, row: hall.row - 3 }
        for (const t of s.changes.world.tiles) {
          if (distance(t, goal) > 5 || distance(t, hall) < 3) continue
          const key = l.construction.preview('mill', t).reason || '可放置'
          placement[key] = (placement[key] ?? 0) + 1
        }
      }
      if (completed !== ship.completed) {
        lastDelivery = s.tick
        completed = ship.completed
      }
    }
    const summary = industrySummary(game)
    for (const key of [
      'ticks',
      'initial',
      'deliveries',
      'plants',
      'failures',
      'retries',
      'stock',
      'ledger',
      'balanceErrors',
      'populationErrors',
    ] as const)
      assert.deepEqual(JSON.parse(JSON.stringify(summary[key])), row[key], key)
    assert.deepEqual(game.simulation.world.atlas!.grants, row.grants)
    assert.equal(ship.gateTicks, row.gateTicks)
    const record = {
      group,
      placement,
      count,
      ticks: s.tick,
      deliveries: completed,
      lastDelivery,
      available: l.stores.map((p) => p.available),
      reserved: l.stores.map((p) => p.reserved),
      plants: summary.plants.map((p) => [p.kind, p.completed, p.reason]),
      balanceErrors: summary.balanceErrors,
    }
    records.push(record)
    console.log(record)
    s.destroy()
  }
  return records
}
for (const group of process.argv.includes('--files') ? ['files'] : ['long', 'scale', 'sparse']) {
  const data = group === 'files' ? await files() : await replay(group)
  if (process.argv.includes('--write'))
    await writeFile('docs/maps-' + group + '-verification.json', JSON.stringify(data, null, 2) + '\n')
}
