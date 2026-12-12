import type { Application } from 'pixi.js'
import type { MapSession } from '../src/session'

function stats(data: number[]) {
  data.sort((a, b) => a - b)
  const p = (n: number) => data[Math.ceil(n * data.length) - 1] ?? 0
  const sum = data.reduce((a, b) => a + b, 0)
  return { samples: data.length, mean: sum / Math.max(1, data.length), p50: p(.5), p95: p(.95), p99: p(.99), max: p(1), sum }
}

/** Loaded only in the dedicated benchmark build. Frame time includes rendering and browser scheduling. */
export async function measure(app: Application, session: MapSession) {
  const s = session.crew, r = s.routes
  await new Promise(resolve => setTimeout(resolve, 3000))
  const memory = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
  const heapStart = memory()
  const frame: number[] = [], ticks: number[] = [], paths: number[] = [], wait: number[] = []
  const backlog: number[] = [], active: number[] = [], requests: number[] = []
  const cohort = new Set<number>()
  const finished = new Set<number>()
  const initial = s.workers.map(w => w.walk)
  const totals = () => ({
    arrived: s.arrived, failed: s.jobs.failed, completed: s.jobs.completed, blocked: s.blocked,
    attempts: s.recoveries, recovered: s.recovered, passes: s.traffic.passes, yields: s.traffic.yields,
    requested: r.requested, processed: r.processed, cancelled: r.cancelled,
  })
  const before = totals()
  const start = s.tick
  const startupPeak = r.peak
  const startupWait = r.totalWait
  const startupRequests = r.processed
  s.onSample = () => {
    ticks.push(s.lastMs)
    paths.push(r.lastMs)
    wait.push(...r.lastWaits)
    backlog.push(r.size)
    active.push(s.active)
    requests.push(r.lastCount)
    // First five seconds of new assignments have at least ~15 s to reach their targets.
    for (const w of s.workers) {
      if (!w.jobId) continue
      if (s.tick - start <= 100 && w.lastJob > start) cohort.add(w.jobId)
      if (w.state === 'Working' && cohort.has(w.jobId)) finished.add(w.jobId)
    }
  }
  let elapsed = 0
  const sample = () => {
    frame.push(app.ticker.elapsedMS)
    elapsed += app.ticker.elapsedMS
    if (elapsed < 20000) return
    app.ticker.remove(sample)
    s.onSample = undefined
    const heapEnd = memory()
    const counts = totals()
    for (const key of Object.keys(counts) as (keyof typeof counts)[]) counts[key] -= before[key]
    const result = {
      count: s.workers.length, movingAtLeastOnce: s.workers.filter((w, i) => w.walk > initial[i]).length,
      settings: s.config, startupPeak, startupWait, startupRequests,
      seed: s.changes.world.seed, startTick: start, endTick: s.tick, elapsed, fps: frame.length * 1000 / elapsed,
      frameMs: stats(frame), simulationMs: stats(ticks), routingMs: stats(paths), requestsPerTick: stats(requests),
      waitTicks: stats(wait), backlog: stats(backlog), active: stats(active), counts,
      cancellationRate: counts.cancelled / Math.max(1, counts.requested),
      cohort: { started: cohort.size, arrived: finished.size, rate: finished.size / Math.max(1, cohort.size) },
      heapStart, heapEnd, renderer: app.renderer.name,
    }
    Object.assign(window, { workerBenchmark: result })
  }
  app.ticker.add(sample)
}
