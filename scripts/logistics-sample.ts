import { economicOrders, economySummary } from './economy-scenario'
import { scenario as workload, summary } from './construction-scenario'
import type { Application } from 'pixi.js'
import type { MapSession } from '../src/session'
import { sum } from '../src/simulation/logistics/inventory'
import { distance, index, neighbors } from '../src/world/hex'
import type { WorkerSystem } from '../src/simulation/workers/system'

const mode = () => new URL(location.href).searchParams.get('scenario')!

/** Benchmark fixtures are installed before the ledger takes its opening balance. */
export function fixture(s: WorkerSystem, scenario = mode()) {
  if (!['gate', 'far', 'cut'].includes(scenario)) return
  const { changes } = s, { world } = changes, entry = world.buildings[0].entrances[0]
  const carrier = s.finder.policy('carrier')
  const open = new Set([index(world, entry)])
  for (const id of open) for (const n of neighbors(world, world.tiles[id])) {
    if (Number.isFinite(carrier.cost(world.tiles[id], n))) open.add(index(world, n))
  }
  const cells = [...open].map(i => world.tiles[i]).filter(p => distance(entry, p) >= (scenario === 'far' ? 25 : 3))
  if (!cells.length) throw Error('No fixture cells')
  for (const [i, p] of cells.slice(0, scenario === 'far' ? 6 : 12).entries()) {
    changes.setGoods(p, { kind: i % 2 ? 'stone' : 'log', amount: 8 })
  }
}

/** PathTool clears its temporary barriers during initialization. Install the cut after that reset. */
export function closeGate(s: WorkerSystem) {
  const { changes } = s, { world } = changes, entry = world.buildings[0].entrances[0]
  for (const n of neighbors(world, entry)) {
    if (s.jobs.policy.canStand(n)) changes.setBarrier(n, true)
  }
  if (!world.barriers.size || neighbors(world, entry).some(p => Number.isFinite(s.finder.policy('carrier').cost(p, entry)))) {
    throw new Error('Unreachable gate fixture is still connected')
  }
}

function stats(values: number[]) {
  values.sort((a, b) => a - b)
  const total = values.reduce((a, b) => a + b, 0)
  const p = (f: number) => values[Math.ceil(values.length * f) - 1] ?? 0
  return { n: values.length, total, mean: total / Math.max(1, values.length), p50: p(.5), p95: p(.95), p99: p(.99), max: p(1) }
}

export function measure(app: Application, session: MapSession) {
  const s = session.crew, l = s.logistics!, { ledger, shipping, harvest, stores } = l
  const economy = import.meta.env.MODE === 'economy-bench'
  const scenario = mode(), speed = ['crowd','gate', 'district', 'rebuild'].includes(scenario) ? 4 : 1
  const run = economy ? economicOrders(l,scenario) : import.meta.env.MODE === 'construction-bench' ? workload(l, scenario) : undefined
  let maxBuilders = 0, maxShipments = 0, maxSites = 0, maxCouriers = 0
  if (scenario === 'cut') closeGate(s)
  session.simulation.speed = speed
  const duration = scenario==='village' ? 1800000 : ['endurance','town'].includes(scenario) ? 600000 : scenario === 'rebuild' ? 90000 : scenario === 'far' ? 75000 : scenario === 'cut' ? 20000 : 40000
  const memory = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
  const { ground } = session.scene
  const warmup = { chunks: ground.chunks, rasterMs: ground.rasterMs }
  const spikes: object[] = []
  let sim = 0, routing = 0, chunks = ground.chunks, raster = ground.rasterMs, lastHeap = memory()
  const tick: number[] = [], paths: number[] = [], queue: number[] = [], waits: number[] = [], frames: number[] = []
  const piles: number[] = [], requests: number[] = []
  const start = performance.now(), heapStart = memory()
  const checkpoints: object[] = []
  const initialDistances = [...s.changes.world.goods.values()].map(p => distance(p, stores[0].building.entrances[0]))
  let maxProducing=0, maxWorking=0
  const snapshot = () => ({ ...(economy && { speed:session.simulation.speed, roles:l.population!.counts(),
    added:l.population!.added, toolsShort:l.population!.shortage('farmer'), processed:{...ledger.processed},
    crops:{...l.cultivation!.yields}, completed:l.construction.completed, populationErrors:l.population!.errors }), wallMs: performance.now() - start, tick: s.tick, heap: memory(),
    produced: { ...ledger.produced }, delivered: { ...ledger.delivered }, piles: s.changes.world.goods.size,
    inTransit: s.workers.filter(w => w.cargo).length, errors: ledger.errors, failed: shipping.failed })
  s.onSample = () => {
    if (run) {
      run()
      if (economy) {
        if (scenario==='village' && s.tick>=24000) session.simulation.speed=4
        if (s.tick%20===0) l.population!.verify()
        let working=0, producing=0
        for (const w of s.workers) if (w.state==='Working') {
          working++
          if (['craft','reap','plant','harvest','sow','prepare'].includes(s.jobs.all.get(w.jobId!)?.task.kind??'')) producing++
        }
        maxWorking=Math.max(maxWorking,working)
        maxProducing=Math.max(maxProducing,producing)
      }
      maxShipments = Math.max(maxShipments, shipping.active.size)
      maxCouriers = Math.max(maxCouriers, s.workers.filter(w => w.cargo).length)
      maxBuilders = Math.max(maxBuilders, s.workers.filter(w => w.profession === 'builder' &&
        w.state === 'Working' && s.jobs.all.get(w.jobId!)?.task.kind === 'build').length)
      maxSites = Math.max(maxSites, [...l.construction.sites.values()].filter(a => a.state !== 'Completed').length)
    }
    sim += s.lastMs
    routing += s.routes.lastMs
    tick.push(s.lastMs)
    paths.push(s.routes.lastMs)
    requests.push(s.routes.lastCount)
    queue.push(s.routes.size)
    waits.push(...s.routes.lastWaits)
    piles.push(s.changes.world.goods.size)
    if (s.tick % 20 === 0) { ledger.verify(); shipping.audit() }
  }
  let previous = start
  const trace = new URL(location.href).searchParams.has('trace')
  const sample = () => {
    const now = performance.now(), wallMs = now - start
    if (trace) performance.mark('settlement.frame')
    if (previous !== start) frames.push(now - previous)
    if (previous !== start && now - previous > 100) {
      spikes.push({ frame: frames.length, atMs: wallMs, gapMs: now - previous, sim, routing,
        chunks: ground.chunks - chunks, rasterMs: ground.rasterMs - raster, heap: memory(), lastHeap })
      if (trace) console.log('gap ' + JSON.stringify(spikes.at(-1)))
    }
    chunks = ground.chunks
    raster = ground.rasterMs
    if (frames.length % 15 === 0) lastHeap = memory()
    sim = routing = 0
    previous = now
    if (wallMs >= (checkpoints.length + 1) * 60000) {
      checkpoints.push(snapshot())
      console.log('progress ' + (economy ? [Math.round(wallMs/60000), s.tick,s.workers.length,
        l.construction.completed,shipping.completed,shipping.failed,ledger.processed.bread,ledger.processed.sickle,
        ledger.errors,l.population!.errors].join(' ') : JSON.stringify(checkpoints.at(-1))))
    }
    if (wallMs < duration) return
    app.ticker.remove(sample)
    s.onSample = undefined
    ledger.verify()
    shipping.audit()
    const frame = stats(frames)
    const result = {
      construction: run ? { ...summary(l), maxSites, maxBuilders, maxShipments, maxCouriers } : undefined,
      economy:economy ? { ...economySummary(l),maxProducing,maxWorking,finalSpeed:session.simulation.speed,
        generator:session.map.world.generatorVersion, switchAtTick:scenario==='village'?24000:null } : undefined,
      terrain: { chunks: ground.chunks - warmup.chunks, rasterMs: ground.rasterMs - warmup.rasterMs }, warmup, spikes, scenario, speed, wallMs, targetMs: duration, seed: session.map.world.seed, ticks: s.tick, count: s.workers.length,
      moved: s.workers.filter(w => w.walk > 0).length, initialDistances, heapStart, heapEnd: memory(),
      fps: 1000 / frame.mean, frameMs: frame, tickMs: stats(tick), pathsMs: stats(paths),
      requests: stats(requests), waitTicks: stats(waits), queue: stats(queue), peakBeforeProcessing: s.routes.peak,
      cancelledRequests: s.routes.cancelled, pileCounts: stats(piles),
      ledger: { initial: ledger.initial, produced: ledger.produced, extracted: ledger.extracted, delivered: ledger.delivered,
        consumed: ledger.consumed, external: ledger.external, log: ledger.balance('log'), stone: ledger.balance('stone'),
        checks: ledger.checks, errors: ledger.errors },
      harvestPerMinute: sum(ledger.produced) * 60000 / wallMs, deliveryPerMinute: sum(ledger.delivered) * 60000 / wallMs,
      stockGain: sum(stores[0].stock), stock: stores[0].stock, booked: stores[0].reserved, active: shipping.active.size,
      harvest: { completed: harvest.completed, failed: harvest.failed, cancelled: harvest.cancelled },
      transport: { completed: shipping.completed, failed: shipping.failed, cancelled: shipping.cancelled },
      allJobs: { completed: s.jobs.completed, failed: s.jobs.failed, cancelled: s.jobs.cancelled },
      gate: { admissions: shipping.admissions, meanTicks: shipping.gateTicks / Math.max(1, shipping.admissions), maxTicks: shipping.gateMax },
      blocked: s.blocked, recoveries: s.recoveries, recovered: s.recovered, checkpoints,
    }
    // The driver reads after another animation frame. Freeze all live stock and budget references now.
    Object.assign(window, { logisticsResult: structuredClone(result) })
  }
  app.ticker.add(sample)
}
