import { industryOrders } from './industry-scenario'
import type { Game } from '../src/save/schema'
import { snapshot } from '../src/save/snapshot'
import { seal, serialize, decode } from '../src/save/codec'
import { restore } from '../src/save/restore'
import { compare } from './save-replay'
import { materials, quantities } from '../src/simulation/logistics/inventory'

declare global {
  interface Window {
    industryBench?: unknown
  }
}
function stats(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b)
  const q = (p: number) => sorted[Math.ceil(p * sorted.length) - 1]
  return {
    n: sorted.length,
    mean: values.reduce((x, y) => x + y, 0) / values.length,
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    max: q(1),
  }
}
const heap = () =>
  (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize

export function industrySummary(game: Game) {
  const s = game.crew,
    l = s.logistics!,
    a = l.ledger,
    t = l.shipping
  a.verify(false)
  l.population!.verify(false)
  t.audit()
  l.industry.audit()
  const plants = [...l.production.plants.values()].map((p) => {
    const age = Math.max(1, s.tick - p.started)
    return {
      id: p.site.building.id,
      kind: p.site.building.kind,
      recipe: p.recipe.id,
      completed: p.site.batches,
      ticks: age,
      utilization: p.activeTicks / age,
      outputFullTicks: p.blocked,
      noInputTicks: p.missingInputs,
      noStaffTicks: p.missingStaff,
      foodCoverage: p.recipe.condition === 'vein' ? 1 - p.missingInputs / age : undefined,
      supply: p.supply.stock,
      output: p.product.stock,
      reason: l.production.status(p),
    }
  })
  const resources = l.industry.state.nodes
  const natural = ['fish', 'coal', 'ironOre', 'goldOre'].map((kind) => {
    const rows = resources.filter((d) => d.kind === kind && d.known)
    return {
      kind,
      count: rows.length,
      remaining: rows.reduce((n, d) => n + d.left, 0),
      replenished: rows.reduce((n, d) => n + d.renewed, 0),
      extracted: rows.reduce((n, d) => n + d.extracted, 0),
    }
  })
  return {
    seed: s.changes.world.seed,
    ticks: s.tick,
    initial: l.population!.initial,
    residents: s.workers.length,
    professions: l.population!.counts(),
    shortage: l.population!.shortageSampleTicks,
    buildings: l.construction.completed,
    plots: l.cultivation!.yields,
    plants,
    natural,
    foodUsed: { bread: a.ingredients.bread, fish: a.ingredients.fish, meat: a.ingredients.meat },
    ledger: a.checkpoint(),
    stock: quantities(Object.fromEntries(materials.map((k) => [k, a.balance(k).stored]))),
    deliveries: t.completed,
    failures: t.failed,
    cancelled: t.cancelled,
    retries: s.shippingRetries,
    reassigned: t.loadedReassignments,
    populationErrors: l.population!.errors,
    balanceErrors: a.errors,
  }
}

export function measureIndustry(game: Game, freeze: (value: boolean) => void) {
  const s = game.crew,
    long = location.search.includes('long'),
    duration = long ? 1800000 : 90000
  const start = performance.now(),
    heapStart = heap(),
    frames: number[] = [],
    cost: number[] = []
  let previous = start,
    maxHeap = 0,
    next = 10000,
    maxEmployed = 0,
    maxWorking = 0,
    accumulated = 0,
    n = 0
  const active = new Set<number>(),
    working = new Set<number>()
  const timeline: unknown[] = []
  if (!long) document.querySelector<HTMLButtonElement>('[data-speed="4"]')!.click()
  s.onSample = () => {
    const before = performance.now()
    industryOrders(game)
    cost.push(s.lastMs + performance.now() - before)
    if (s.tick % 20) return
    let employed = 0,
      duty = 0
    for (const w of s.workers) {
      if (w.jobId || s.logistics!.shipping.get(w)) {
        active.add(w.id)
        employed++
      }
      if (w.state === 'Working') {
        working.add(w.id)
        duty++
      }
    }
    maxEmployed = Math.max(maxEmployed, employed)
    maxWorking = Math.max(maxWorking, duty)
    accumulated += employed
    n++
    const l = s.logistics!
    l.ledger.verify(false)
    l.population!.verify(false)
    l.industry.audit()
    l.shipping.audit()
  }
  async function frame() {
    const now = performance.now(),
      ms = now - start,
      l = s.logistics!
    frames.push(now - previous)
    previous = now
    if (ms >= next) {
      next += 10000
      const row = {
        tick: s.tick,
        ms,
        people: s.workers.length,
        sites: l.construction.completed,
        deliveries: l.shipping.completed,
        made: { ...l.ledger.processed },
        heap: heap(),
      }
      maxHeap = Math.max(maxHeap, row.heap ?? 0)
      timeline.push(row)
      if (!long || timeline.length % 6 === 0) console.log('minute ' + JSON.stringify(row))
    }
    if (ms < duration) {
      requestAnimationFrame(frame)
      return
    }
    freeze(true)
    const summary = industrySummary(game)
    const data = serialize(await seal(snapshot(game, { slot: 'manual', name: '產業驗收' })))
    const copy = restore((await decode(data)).state)
    await compare(game, copy)
    copy.crew.destroy()
    window.industryBench = {
      ...summary,
      long,
      wallMs: ms,
      speed: game.simulation.speed,
      fps: (frames.length * 1000) / ms,
      frameMs: stats(frames),
      updateMs: stats(cost),
      heapStart,
      maxHeap,
      heapEnd: heap(),
      timeline,
      saveBytes: new TextEncoder().encode(data).length,
      meanEmployed: accumulated / n,
      maxEmployed,
      maxWorking,
      observedEmployed: active.size,
      observedWorking: working.size,
    }
  }
  requestAnimationFrame(frame)
}
