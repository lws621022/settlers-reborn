import { SaveManager } from '../../src/save/manager'
import { startGame, run } from '../../scripts/save-scenario'
import { capture } from '../../src/save/snapshot'
import { digest } from '../../src/save/checksum'
import legacyText from '../../docs/demo.settlers.json?raw'

function check(value: unknown) {
  if (!value) throw Error('存檔交易測試失敗')
}
const manager = new SaveManager()
const g = startGame()
const raw = '<img src=x onerror=alert(1)>'
const original = await manager.save(g, 'manual', raw, {
  thumbnail: () => {
    throw Error('GPU')
  },
})
check(!original.thumbnail && original.name === raw)
const before = await digest(capture(g))
const request = manager.save(g, 'auto', '1')
run(g, 20)
const first = await request
const frozen = await manager.load(first)
check(before === (await digest(capture(frozen.game))))
frozen.game.crew.destroy()
for (let i = 2; i <= 6; i++) await manager.save(g, 'auto', String(i))
const backups = () =>
  manager.storage.list().then((list) =>
    list
      .filter((e) => e.slot === 'auto')
      .map((e) => e.name)
      .join(',')
  )
check((await backups()) === '6,5,4,3,2')
const put = IDBObjectStore.prototype.put
IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
  const request = put.apply(this, args)
  if (this.name === 'contents') {
    IDBObjectStore.prototype.put = put
    this.transaction.abort()
  }
  return request
}
check(
  await manager.save(g, 'auto', '7').then(
    () => false,
    () => true
  )
)
check((await backups()) === '6,5,4,3,2')
const results = await Promise.allSettled(
  ['a', 'b'].map((name) => manager.save(g, 'manual', name, { previous: original }))
)
check(results.filter((r) => r.status === 'fulfilled').length === 1)
check(
  await manager.storage.remove(original).then(
    () => false,
    () => true
  )
)
for (let i = 2; i <= 20; i++) await manager.save(g, 'manual', String(i))
check(
  await manager.save(g, 'manual', 'overflow').then(
    () => false,
    () => true
  )
)
check((await manager.storage.list()).length === 25)
// Seed the same database with the released V0.7 world, as if autosaved by the old client.
const { checksum: priorHash, ...legacy } = JSON.parse(legacyText)
check(legacy.schemaVersion === 1 && priorHash === await digest(legacy))
legacy.slot = 'auto'
const oldSave = { ...legacy, checksum: await digest(legacy) }
const bytes = JSON.stringify(oldSave)
const prior = await manager.storage.write(oldSave, bytes)
const migrated = await manager.load(prior)
check(migrated.game.crew.workers.length === 30)
migrated.game.crew.destroy()
await manager.save(g,'auto','8')
check((await manager.storage.list()).length === 26)
check(await manager.storage.read(prior.id) === bytes)
check(await (await manager.export(prior)).text() === bytes)
g.crew.destroy()
document.title = 'saves-ok'
