import { writeFile } from 'node:fs/promises'
import { replay } from './save-replay'
import { startGame, run } from './save-scenario'
import { snapshot, capture } from '../src/save/snapshot'
import { seal, serialize, decode } from '../src/save/codec'
import { restore } from '../src/save/restore'
import { digest } from '../src/save/checksum'

const report = await replay()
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
  await writeFile('docs/save-replay.json', JSON.stringify(report, null, 2) + '\n')
  await writeFile('docs/demo.settlers.json', file + '\n')
}
console.log('demo', draft.population, draft.buildings, test.crew.logistics!.ledger.processed.bread)
g.crew.destroy()
test.crew.destroy()
