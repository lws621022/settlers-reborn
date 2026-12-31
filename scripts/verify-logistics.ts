import { roles } from '../src/simulation/economy/recipes'
import { economicOrders, economySummary } from './economy-scenario'
import { quantities, type Stock } from '../src/simulation/logistics/inventory'
import { strict as assert } from 'node:assert'
import { readFileSync, writeFileSync } from 'node:fs'
import { closeGate, fixture } from './logistics-sample'
import { Logistics } from '../src/simulation/logistics/system'
import { WorkerSystem } from '../src/simulation/workers/system'
import { WorldChanges } from '../src/world/changes'
import { generateWorld } from '../src/world/generate'
import { scenario, summary } from './construction-scenario'
import { legacyStaff } from '../src/data/logistics.json'
import { distance } from '../src/world/hex'

/** Replay the recorded tick count on the current source. Wall-clock timings are deliberately excluded. */
const military = process.argv.includes('construction') && process.argv.includes('--military')
const economics = process.argv.includes('economy')
const building = economics || process.argv.includes('construction')
for (const suite of building ? ['construction'] : ['endurance', 'scale', 'scenarios']) {
  const path = economics ? 'docs/economy.json' : building
    ? (process.argv.includes('--factions')?'docs/v012-district.json':military ? 'docs/v011-district.json' : process.argv.includes('--all11') ? 'docs/v011-construction.json' : process.argv.includes('--all12') ? 'docs/v012-construction.json' : process.argv.includes('--maps') ? 'docs/v09-construction.json' : process.argv.includes('--current') ? 'docs/v08-construction.json'
      : process.argv.includes('--v07') ? 'docs/v07-construction.json'
      : process.argv.includes('--redraw') ? 'docs/v06-construction.json' : 'docs/construction.json')
    : (process.argv.includes('--current') ? 'docs/v06-logistics-' : 'docs/v05-logistics-') + suite + '.json'
  const report = JSON.parse(readFileSync(path, 'utf8'))
  if (military) assert.deepEqual(report.samples.map((s:{scenario:string,count:number})=>[s.scenario,s.count]), [20,100,500,1000].map(n=>['district',n]))
  else if (building) assert.equal(report.samples.length, economics ? 5 : 6)
  // V0.5 journals had three material columns and no equipment column.
  const upgrade = (v:unknown) => {
    if (!v || typeof v !== 'object') return
    if ('log' in v && 'stone' in v && 'plank' in v && typeof v.log==='number')
      Object.assign(v, quantities(v as Stock))
    if ('actual' in v && 'difference' in v && !('equipped' in v)) Object.assign(v,{equipped:0})
    for (const child of Object.values(v)) upgrade(child)
  }
  const retrySamples = []
  for (const row of report.samples) {
    // The redraw control spans both journal formats. Only extend legacy rows in memory.
    if (!('fish' in row.stock)) upgrade(row)
    const changes = new WorldChanges(generateWorld(row.seed,row.economy?.generator))
    const s = new WorkerSystem(changes, { count: row.economy?.initial ?? row.count })
    fixture(s, row.scenario)
    const l = new Logistics(s, building ? undefined : legacyStaff,economics)
    const run = economics ? economicOrders(l,row.scenario) : building ? scenario(l, row.scenario) : undefined
    if (row.scenario === 'cut') closeGate(s)
    const { ledger, shipping: t } = l
    let workingPeak=0, producingPeak=0
    let maxBuilders = 0, maxCouriers = 0, maxShipments = 0, maxSites = 0
    assert.equal(s.workers.length, row.economy?.initial ?? row.count)
    assert.ok(row.wallMs >= row.targetMs && row.frameMs.n > 0)
    if (suite === 'endurance') assert.ok(row.wallMs >= 600000)
    for (let i = 1; i <= row.ticks; i++) {
      s.update(changes.world, i, .05)
      run?.()
      if (economics) {
        if (i%20===0) l.population!.verify()
        const working=s.workers.filter(w=>w.state==='Working')
        workingPeak=Math.max(workingPeak,working.length)
        producingPeak=Math.max(producingPeak,working.filter(w=>['craft','reap','plant','harvest','sow','prepare']
          .includes(s.jobs.all.get(w.jobId!)?.task.kind??'')).length)
      }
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
    if (economics) {
      const { maxWorking, maxProducing, generator, finalSpeed, switchAtTick, ...state } = row.economy
      retrySamples.push({ scenario: row.scenario, initial: row.economy.initial, ticks: row.ticks,
        legRetries: s.shippingRetries, loadedReassignments: t.loadedReassignments,
        failed: t.failed, completed: t.completed, cancelled: t.cancelled })
      assert.equal(row.count,s.workers.length)
      assert.equal(maxWorking,workingPeak)
      assert.equal(maxProducing,producingPeak)
      const actual=economySummary(l)
      for(const r of roles){
        state.roles[r]??=0
        state.targets[r]??=0
      }
      for(const k of Object.keys(actual.balances))state.balances[k]??=Object.fromEntries(Object.keys(actual.balances.log).map(x=>[x,0]))
      assert.deepEqual(state,actual)
      if (row.scenario==='village') assert.ok(row.wallMs>=1800000 && row.economy.finalSpeed===4)
    }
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
    console.log('Verified', row.scenario, row.count, row.ticks, 'ticks')
    s.destroy()
  }
  if (economics && process.argv.includes('--metrics')) {
    writeFileSync('docs/economy-retries.json', JSON.stringify({ source:path, retrySamples }, null, 2) + '\n')
  }
}
