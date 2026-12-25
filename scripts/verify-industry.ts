import { strict as assert } from 'node:assert'
import { readFile, writeFile } from 'node:fs/promises'
import { basin, industryOrders } from './industry-scenario'
import { industrySummary } from './industry-sample'
import {historical, compare, roundTrip } from './save-replay'
import { digest } from '../src/save/checksum'
import { capture, snapshot } from '../src/save/snapshot'
import { seal, serialize, decode } from '../src/save/codec'
import { restore } from '../src/save/restore'
import type { Game } from '../src/save/schema'
import type { Material } from '../src/world/model'

function until(g: Game, target: number) {
  while (g.crew.tick < target) {
    g.simulation.advance(0.05)
    industryOrders(g)
  }
}

function previousSummary(game:Game){
  const summary=industrySummary(game)
  for(const fields of [summary.professions,summary.shortage]){
    assert.equal(fields.explorer,0)
    Reflect.deleteProperty(fields,'explorer')
  }
  return summary
}

async function deterministic() {
  const a = basin(),
    b = basin(),
    split = 12100
  until(a, split)
  until(b, split)
  // Exercise outstanding dispatch policy changes as well as current work.
  for (const g of [a, b]) {
    g.crew.logistics!.shipping.allocation.request('iron', 0, 1)
    g.simulation.advance(0.013)
  }
  const loaded = await roundTrip(b)
  const checks = []
  for (const offset of [0, 1, 100, 1000, 10000]) {
    for (const g of [a, loaded]) until(g, split + offset)
    checks.push({ offset, ...(await compare(a, loaded,true)) })
  }
  const stamp = Date.UTC(2026, 11, 15)
  const draft = snapshot(a, {
    slot: 'manual',
    name: '河谷試煉 · 三礦與工坊',
    id: '00000000-0000-4000-8000-000000000008',
  })
  const file = serialize(await seal({ ...draft, createdAt: stamp, modifiedAt: stamp }))
  const report = { split, checks, summary: previousSummary(a) }
  for (const k of [
    'plank',
    'bread',
    'fish',
    'livestock',
    'meat',
    'coal',
    'ironOre',
    'goldOre',
    'iron',
    'gold',
    'sword',
    'bow',
    'pickaxe',
  ] as Material[])
    assert.ok(report.summary.ledger.processed[k], k)
  assert.ok(report.summary.ledger.processed.pickaxe > report.summary.ledger.initial.iron)
  assert.equal(report.summary.ledger.external.iron, 0)
  const demoPath = 'docs/industry.settlers.json',
    reportPath = 'docs/industry-replay.json'
  if (process.argv.includes('--write')) {
    await writeFile('docs/v010-industry-replay.json', JSON.stringify(report, null, 2) + '\n')
    await writeFile('docs/v010-industry.settlers.json', file + '\n')
  }
  const demo = restore((await decode(await readFile(demoPath, 'utf8'))).state)
  assert.equal(await digest(historical(capture(a))),await digest(historical(capture(demo))))
  assert.deepEqual(JSON.parse(JSON.stringify(report)), JSON.parse(await readFile(reportPath, 'utf8')))
  for (const g of [a, loaded, demo]) g.crew.destroy()
  console.log(
    'Verified industry demo and state digests',
    checks.map((v) => v.tick)
  )
}

async function recorded(suite: string) {
  const raw = JSON.parse(await readFile('docs/industry-' + suite + '.json', 'utf8'))
  assert.equal(raw.samples.length, suite === 'long' ? 1 : suite === 'district' ? 3 : 4)
  for (const sample of raw.samples) {
    assert.ok(sample.wallMs >= (sample.long ? 1800000 : 90000))
    const g = basin(sample.requested,suite==='district')
    until(g, sample.ticks)
    const actual = previousSummary(g)
    for (const [key, value] of Object.entries(JSON.parse(JSON.stringify(actual))))
      assert.deepEqual(sample[key], value, key)
    console.log('Verified browser simulation', suite, sample.initial, sample.ticks, sample.deliveries)
    g.crew.destroy()
  }
}
await deterministic()
for (const suite of ['long', 'scale','district']) if (process.argv.includes('--' + suite)) await recorded(suite)
