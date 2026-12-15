import type { GameAccess } from '../src/save/access'
import { SaveManager, timings } from '../src/save/manager'
import { SaveStorage } from '../src/save/storage'
import { capture } from '../src/save/snapshot'
import { digest } from '../src/save/checksum'
import { orders } from './save-scenario'

const memory = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize
const frame = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()))
function stats(ms: number[]) {
  const a = [...ms].sort((a, b) => a - b)
  const p = (v: number) => a[Math.ceil(a.length * v) - 1]
  return {
    n: a.length,
    p50: p(0.5),
    p95: p(0.95),
    p99: p(0.99),
    max: p(1),
    fps: (1000 * a.length) / a.reduce((n, x) => n + x, 0),
  }
}

declare global {
  interface Window {
    saveBench?: unknown
  }
}
export async function benchmark(access: GameAccess) {
  const long = new URL(location.href).searchParams.has('long')
  const manager = new SaveManager(new SaveStorage('bench-' + crypto.randomUUID()))
  const trigger = [
    65, 210, 535, 935, 1415, 2650, 4355, 5280, 5805, 6855, 9900, 14500, 18000, 22400, 27900, 34000, 42500, 53600,
    68000,
  ]
  const start = performance.now(),
    heapStart = memory(),
    rows: unknown[] = [],
    intervals: number[] = []
  let previous = start,
    running = true
  const measure = () => {
    const now = performance.now()
    intervals.push(now - previous)
    previous = now
    if (running) requestAnimationFrame(measure)
  }
  requestAnimationFrame(measure)
  function attach() {
    const s = access.current().crew
    if (long)
      s.onSample = () => {
        orders(access.current())
        if (s.tick === 24000) document.querySelector<HTMLButtonElement>('[data-speed="4"]')!.click()
      }
  }
  attach()
  async function cycle() {
    access.freeze(true)
    const g = access.current(),
      s = g.crew,
      l = s.logistics!,
      tick = s.tick
    const before = await digest(capture(g))
    await frame()
    const metrics = timings(),
      heapBefore = memory(),
      startFrame = intervals.length
    const phases = [...new Set([...l.shipping.active.values()].map((t) => t.phase))]
    const sites = [...new Set([...l.construction.sites.values()].map((t) => t.state))]
    const entry = await manager.save(g, 'auto', '量測', {
      metrics,
      view: access.view(),
      thumbnail: access.thumbnail,
    })
    await frame()
    await frame()
    const readFrame = intervals.length
    const { game, view } = await manager.load(entry, metrics)
    const t = performance.now()
    access.load(game, view)
    const scene = performance.now() - t
    attach()
    await frame()
    await frame()
    await frame()
    const endFrame = intervals.length,
      heapAfter = memory()
    const after = await digest(capture(access.current()))
    if (before !== after || s.workers.length) throw Error('狀態或世界釋放異常 ' + tick)
    const next = game.crew.logistics!
    next.shipping.audit()
    next.ledger.verify()
    next.population!.verify()
    const row = {
      tick,
      ms: performance.now() - start,
      count: entry.population,
      buildings: entry.buildings,
      phases,
      sites,
      speed: game.simulation.speed,
      bytes: entry.bytes,
      ...metrics,
      scene,
      saveFrames: intervals.slice(startFrame, readFrame),
      loadFrames: intervals.slice(readFrame, endFrame),
      heapBefore,
      heapAfter,
      digest: after,
      balances: next.ledger.errors,
      populationErrors: next.population!.errors,
      food: next.ledger.processed.bread,
      crops: { ...next.cultivation!.yields },
      deliveries: next.shipping.completed,
    }
    rows.push(row)
    console.log(
      'checkpoint ' + [tick, entry.population, entry.bytes, row.food, Math.round(row.ms / 1000)].join(' ')
    )
    access.freeze(false)
  }

  if (long) {
    let next = 60000
    while (performance.now() - start < 1800000 || access.current().crew.tick < 71500) {
      await frame()
      if (performance.now() - start >= next) {
        console.log('minute ' + [Math.round(next / 60000), access.current().crew.tick].join(' '))
        next += 60000
      }
      if (trigger.length && access.current().crew.tick >= trigger[0]) {
        trigger.shift()
        await cycle()
      }
    }
    await cycle()
    if (!access.current().crew.logistics!.ledger.processed.bread || rows.length < 20) throw Error('未完成經濟循環')
  } else {
    for (const threshold of [105, 155, 205]) {
      while (access.current().crew.tick < threshold) await frame()
      await cycle()
    }
  }
  running = false
  const stored = (await manager.storage.list()).length
  if (stored !== Math.min(5, rows.length)) throw Error('備份輪替錯誤')
  window.saveBench = {
    long,
    seed: 240618,
    wallMs: performance.now() - start,
    heapStart,
    heapEnd: memory(),
    stored,
    frames: stats(intervals.slice(1)),
    rows,
  }
}
