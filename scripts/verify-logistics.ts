import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { closeGate, fixture } from './logistics-sample'
import { Logistics } from '../src/simulation/logistics/system'
import { WorkerSystem } from '../src/simulation/workers/system'
import { WorldChanges } from '../src/world/changes'
import { generateWorld } from '../src/world/generate'
import { scenario, summary } from './construction-scenario'
import { legacyStaff } from '../src/data/logistics.json'
import { distance } from '../src/world/hex'

/** Replay the recorded tick count on the current source. Wall-clock timings are deliberately excluded. */
const building = process.argv.includes('construction')
for (const suite of building ? ['construction'] : ['endurance', 'scale', 'scenarios']) {
  const report = JSON.parse(readFileSync(building ? 'docs/construction.json' : 'docs/v05-logistics-' + suite + '.json', 'utf8'))
  if (building) assert.equal(report.samples.length, 6)
  for (const row of report.samples) {
    const changes = new WorldChanges(generateWorld(row.seed))
    const s = new WorkerSystem(changes, { count: row.count })
    fixture(s, row.scenario)
    const l = new Logistics(s, building ? undefined : legacyStaff)
    const run = building ? scenario(l, row.scenario) : undefined
    if (row.scenario === 'cut') closeGate(s)
    const { ledger, shipping: t } = l
    let maxBuilders = 0, maxCouriers = 0, maxShipments = 0, maxSites = 0
    assert.equal(s.workers.length, row.count)
    assert.ok(row.wallMs >= row.targetMs && row.frameMs.n > 0)
    if (suite === 'endurance') assert.ok(row.wallMs >= 600000)
    for (let i = 1; i <= row.ticks; i++) {
      s.update(changes.world, i, .05)
      run?.()
      if (building) {
        maxBuilders = Math.max(maxBuilders, s.workers.filter(w => w.profession === 'builder'
          && w.state === 'Working' && s.jobs.all.get(w.jobId!)?.task.kind === 'build').length)
        maxCouriers = Math.max(maxCouriers, s.workers.filter(w => w.cargo).length)
        maxShipments = Math.max(maxShipments, t.active.size)
        maxSites = Math.max(maxSites, [...l.construction.sites.values()].filter(a => a.state !== 'Completed').length)
      }
      assert.ok(s.routes.lastCount <= s.config.pathBudget)
      if (i % 20 === 0) { ledger.verify(); t.audit() }
    }
    ledger.verify()
    t.audit()
    if (building) {
      if (row.scenario === 'town') assert.ok(row.wallMs >= 600000)
      assert.deepEqual(row.construction, { ...summary(l), maxBuilders, maxCouriers, maxShipments, maxSites })
    }
    assert.deepEqual(row.stock, l.stores[0].stock)
    assert.deepEqual(row.ledger.produced, ledger.produced)
    assert.deepEqual(row.ledger.delivered, ledger.delivered)
    assert.deepEqual(row.ledger.extracted, ledger.extracted)
    assert.deepEqual(row.ledger.log, ledger.balance('log'))
    assert.deepEqual(row.ledger.stone, ledger.balance('stone'))
    assert.equal(row.ledger.errors, 0)
    assert.deepEqual(row.ledger.initial, ledger.initial)
    assert.deepEqual(row.ledger.external, ledger.external)
    assert.deepEqual(row.ledger.consumed, ledger.consumed)
    assert.equal(row.ledger.checks, ledger.checks)
    assert.equal(row.active, t.active.size)
    assert.equal(row.booked, l.stores[0].reserved)
    assert.equal(row.gate.admissions, t.admissions)
    assert.equal(row.gate.meanTicks, t.gateTicks / Math.max(1, t.admissions))
    for (const [record, counters] of [[row.harvest, l.harvest], [row.allJobs, s.jobs]]) {
      for (const outcome of ['completed','failed','cancelled']) assert.equal(record[outcome], counters[outcome])
    }
    assert.equal(row.requests.total, s.routes.processed)
    assert.equal(row.waitTicks.total, s.routes.totalWait)
    assert.equal(row.blocked, s.blocked)
    assert.equal(row.recoveries, s.recoveries)
    assert.equal(row.recovered, s.recovered)
    assert.equal(row.gate.maxTicks, t.gateMax)
    assert.deepEqual(row.transport, { completed: t.completed, failed: t.failed, cancelled: t.cancelled })
    if (row.scenario === 'far') {
      assert.ok(t.history.some(x => x.phase === 'completed' && x.source && distance(x.source, x.entrance) >= 25))
    }
    if (row.scenario === 'cut') assert.ok(t.completed === 0 && t.failed > 0)
    console.log('Verified', row.scenario, row.count, row.ticks, 'ticks', 'stock', row.stock)
    s.destroy()
  }
}
