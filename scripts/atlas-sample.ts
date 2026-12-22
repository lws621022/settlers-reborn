import { industrySummary } from './industry-sample'
import { defaults } from '../src/world/atlas'
import { generateRegion } from '../src/world/regions'
import { startRegion } from '../src/simulation/expedition'
import { distance } from '../src/world/hex'
import { districtCrew } from './district-crew'
import type { Game } from '../src/save/schema'
import type { Plan } from '../src/simulation/construction/placement'
declare global {
  interface Window {
    atlasBench?: unknown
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

export function orders(game: Game) {
  const s = game.crew,
    l = s.logistics!,
    c = l.construction,
    pop = l.population!,
    world = s.changes.world
  const { col: x, row: y } = world.buildings[0]
  const list: [Plan, number, number][] = [
    ['mill', 5, -3],
    ['well', -6, -4],
    ['farm', -5, 6],
    ['depot', 6, 6],
    ['nursery', 8, 3],
    ['windmill', -7, 4],
    ['bakery', -3, -6],
    ['lodge', 4, -7],
    ['well', 2, 7],
    ['farm', -8, -1],
    ['mill', -3, 8],
    ['depot', -7, -5],
  ]
  const cells = world.tiles.filter((t) => distance(t, { col: x, row: y }) < 14)
  const options = list.map(([, dx, dy]) => {
    const p = { col: x + dx, row: y + dy }
    return cells.filter((t) => distance(t, p) <= 5).sort((a, b) => distance(a, p) - distance(b, p))
  })
  return () => {
    if (s.tick % 40 !== 1) return
    if (s.tick === 1) {
      pop.target('general', 0)
      pop.target('quarrier', 1)
      if (pop.initial >= 100) {
        pop.target('forester', 4)
        pop.target('builder', 8)
        pop.target('porter', 48)
      }
    }
    const i = c.sites.size
    if (i >= list.length || i - c.completed >= (pop.initial >= 100 ? 8 : 3)) return
    const kind = list[i][0]
    const p = options[i].find(
      (t) => world.buildings.every((b) => distance(t, b) >= 3) && !c.preview(kind, t).reason
    )
    if (p) c.place(kind, p)
  }
}
export function measureAtlas(access: { freeze: (v: boolean) => void; load: (g: Game) => void }) {
  const query = new URLSearchParams(location.search)
  const count = Number(query.get('count')),
    size = Number(query.get('size')),
    mode = query.get('mode')
  const before = performance.now(),
    emptyHeap = heap()
  const w = generateRegion({ ...defaults, size, forest: mode === 'sparse' ? 20 : defaults.forest })
  const generated = performance.now()
  const game = startRegion(
    w,
    {
      population: count,
      free: true,
      unlimited: true,
      fast: true,
      outside: true,
      supplies: { log: 100, stone: 100, plank: 90, iron: 16 },
    },
    count >= 100 ? districtCrew(count) : undefined
  )
  const ready = performance.now()
  access.load(game)
  const installed = performance.now()
  const s = game.crew,
    freeze = access.freeze,
    long = mode === 'long',
    duration = long
      ? 1800000
      : mode === 'scale' || mode === 'sparse'
        ? 90000
        : mode === 'smoke'
          ? 3500
          : 15000
  const plan = orders(game)
  const routes: number[] = [],
    wait: number[] = [],
    search: number[] = []
  let visited = 0,
    found = 0,
    firstFrameMs = 0
  const center = worldCenter()
  function worldCenter() {
    return game.simulation.world.buildings[0].entrances[0]
  }
  if (mode === 'sizes')
    for (let i = 0; i < 100; i++) {
      const t = performance.now()
      const result = s.finder.find({
        start: center,
        target: { col: center.col + (i % 10) - 5, row: center.row + Math.floor(i / 10) - 6 },
        profile: 'carrier',
      })
      search.push(performance.now() - t)
      visited += result.expanded
      if (result.path) found++
    }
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
  if (mode !== 'sizes') document.querySelector<HTMLButtonElement>('[data-speed="4"]')!.click()
  s.onSample = () => {
    const before = performance.now()
    plan()
    routes.push(s.routes.lastMs)
    wait.push(...s.routes.lastWaits)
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
    if (frames.length === 1) firstFrameMs = now - before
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
    const warehouse = l.stores.map((p) => ({
      id: p.id,
      capacity: p.capacity,
      available: p.available,
      reserved: p.reserved,
    }))
    window.atlasBench = {
      size,
      forest: w.atlas.settings.forest,
      mode,
      emptyHeap,
      generateMs: generated - before,
      validateAndStartMs: ready - generated,
      installMs: installed - ready,
      firstFrameMs,
      searchMs: stats(search),
      visited,
      found,
      routingMs: stats(routes),
      waitTicks: stats(wait),
      warehouse,
      blocked: s.blocked,
      recoveries: s.recoveries,
      gateTicks: l.shipping.gateTicks,
      gateMax: l.shipping.gateMax,
      grants: game.simulation.world.atlas?.grants,
      locations: game.simulation.world.buildings.map(({ kind, col, row }) => ({ kind, col, row })),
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
      meanEmployed: accumulated / n,
      maxEmployed,
      maxWorking,
      observedEmployed: active.size,
      observedWorking: working.size,
    }
  }
  requestAnimationFrame(frame)
}
