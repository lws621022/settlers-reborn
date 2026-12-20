import { mkdirSync, writeFileSync } from 'node:fs'
import { generateWorld } from '../src/world/generate'
import { WorldChanges } from '../src/world/changes'
import { WorkerSystem } from '../src/simulation/workers/system'
import { Logistics } from '../src/simulation/logistics/system'
import { survey } from '../src/simulation/economy/opening'
import { schedule } from './construction-scenario'
import type { Plan } from '../src/simulation/construction/placement'
import cfg from '../src/data/economy.json'

/** A land and accessibility check only. It makes no claim about subsequent scheduling or completion. */
const order: Plan[] = ['mill', 'nursery', 'house', 'farm', 'well', 'windmill', 'bakery', 'smithy', 'depot']
const cases = []
for (const seed of [240618, 0, 4294967295, ...Array.from({ length: 29 }, (_, i) => i + 1)]) {
  for (const version of [1, cfg.generatorVersion]) {
    const world = generateWorld(seed, version)
    const changes = new WorldChanges(world),
      s = new WorkerSystem(changes)
    const l = new Logistics(s)
    const { timber, stone, accessible } = survey(s)
    const { log: reserveLog, stone: reserveStone } = l.stores[0].stock
    const placed: Plan[] = []
    for (const kind of order) {
      if (!schedule(l, kind, 3) && !schedule(l, kind, 2)) continue
      s.update(world, s.tick + 1, 0.05)
      if ([...l.construction.sites.values()].at(-1)?.building.kind === kind) placed.push(kind)
    }
    l.ledger.verify()
    l.shipping.audit()
    l.population?.verify()
    cases.push({
      seed,
      version,
      owned: world.tiles.filter((t) => t.owner === 1).length,
      accessible,
      reserveLog,
      reserveStone,
      timber,
      stone,
      initial: s.workers.length,
      placed,
    })
    s.destroy()
  }
}
for (const version of [1, 2]) {
  const rows = cases.filter((x) => x.version === version)
  const mean = (k: 'owned' | 'accessible') => rows.reduce((a, r) => a + r[k], 0) / rows.length
  console.log({
    version,
    owned: mean('owned'),
    accessible: mean('accessible'),
    nine: rows.filter((r) => r.placed.length === order.length).length,
    minTimber: Math.min(...rows.map((r) => r.timber)),
    minStone: Math.min(...rows.map((r) => r.stone)),
    missing: rows.filter((r) => !r.stone || r.timber < 9).map((r) => r.seed),
  })
}
mkdirSync('tmp', { recursive: true })
writeFileSync('tmp/openings-v08.json', JSON.stringify({ order, cases }, null, 2) + '\n')
