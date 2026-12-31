import { readFile, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { historical, compare, replay, roundTrip } from './save-replay'
import { startGame, run } from './save-scenario'
import { snapshot, capture } from '../src/save/snapshot'
import { seal, serialize, decode } from '../src/save/codec'
import { restore } from '../src/save/restore'
import { digest } from '../src/save/checksum'

const report = await replay(true)
console.log(report)
const g = startGame()
run(g, 11500)
const stamp = Date.UTC(2026, 11, 14)
const draft = snapshot(g, {
  slot: 'manual',
  name: '河谷聚落 · 麵包坊與農田',
  id: '00000000-0000-4000-8000-000000000007',
})
const file = serialize(await seal({ ...draft, createdAt: stamp, modifiedAt: stamp }))
const test = restore((await decode(file)).state)
if ((await digest(capture(g))) !== (await digest(capture(test)))) throw Error('示範檔不一致')
if (process.argv.includes('--write')) {
  await writeFile('docs/v010-save-replay.json', JSON.stringify(report, null, 2) + '\n')
  // Keep the released V0.7 demo immutable. V0.8 ships a separate industrial example.
} else {
  const demo = restore((await decode(await readFile('docs/demo.settlers.json', 'utf8'))).state)
  // A newly migrated fish stock starts full, independent of past recreation intervals.
  // Test continuity of all original fields without conflating either natural-resource clock.
  const current=capture(g), migrated=capture(demo)
  assert.deepEqual({...current.logistics.industry,nodes:[]},{...migrated.logistics.industry,nodes:[]})
  assert.deepEqual(migrated.logistics.industry.nodes.map(({next,...d})=>d),current.logistics.industry.nodes.map(({next,...d})=>d))
  migrated.logistics.industry=current.logistics.industry
  assert.equal(await digest(historical(migrated)),await digest(historical(current)))
  demo.crew.destroy()
  assert.deepEqual(report, JSON.parse(await readFile('docs/v08-save-replay.json', 'utf8')))
}
console.log('demo', draft.population, draft.buildings, test.crew.logistics!.ledger.processed.bread)
g.crew.destroy()
test.crew.destroy()

// Recorded frames may span more than one tick. Replay the actual sample ticks, not the target thresholds.
// The two Node worlds share a fixed 50 ms cadence. The browser's sub-tick remainder can differ.
if (process.argv.includes('--samples')) {
  const path = process.argv.includes('--factions')?'docs/v012-saves-scale.json':process.argv.includes('--military')?'docs/v011-saves-scale.json':process.argv.includes('--territory')?'docs/v010-saves-scale.json':process.argv.includes('--maps')?'docs/v09-saves-scale.json':process.argv.includes('--current')?'docs/v08-saves-scale.json':process.argv.includes('--scale') ? 'docs/saves-scale.json' : 'docs/saves.json'
  const data = JSON.parse(await readFile(path, 'utf8'))
  for (const sample of data.samples) {
    assert.equal(sample.seed, 240618)
    const count = sample.long ? 20 : sample.rows[0].count
    const continuous = startGame(count)
    let resumed = startGame(count)
    for (const row of sample.rows) {
      assert.ok(row.tick > continuous.crew.tick)
      for (const world of [continuous, resumed]) {
        if (sample.long) run(world, row.tick - world.crew.tick)
        else while (world.crew.tick < row.tick) world.simulation.advance(0.05)
      }
      resumed = await roundTrip(resumed)
      const result = await compare(continuous, resumed)
      assert.equal(result.population, row.count)
      assert.equal(result.buildings, row.buildings)
      assert.equal(result.bread, row.food)
      assert.equal(result.deliveries, row.deliveries)
      assert.deepEqual(resumed.crew.logistics!.cultivation!.yields, row.crops)
      assert.equal(row.balances + row.populationErrors, 0)
    }
    console.log('Verified', sample.long ? 'settlement' : 'scale', count, sample.rows.length, 'checkpoints')
    continuous.crew.destroy()
    resumed.crew.destroy()
  }
}
