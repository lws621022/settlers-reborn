import { expect, test } from 'vitest'
import { WorkerSystem } from '../../src/simulation/workers/system'
import { Worker } from '../../src/simulation/workers/model'
import { Simulation } from '../../src/simulation/systems'
import { WorldChanges } from '../../src/world/changes'
import { generateWorld } from '../../src/world/generate'
import { distance, index, type Cell } from '../../src/world/hex'
import { building, cell, plain } from './fixture'

function manual(c: WorldChanges, starts: Cell[], pathBudget = 2) {
  const system = new WorkerSystem(c, { pathBudget, workTicks: 5, idleTicks: 3 },
    starts.map((p, i) => new Worker(i + 1, 1, p, 4)))
  system.autonomous = false
  return system
}

function step(s: WorkerSystem, ticks = 1) {
  for (let i = 0; i < ticks; i++) {
    s.update(s.changes.world, s.tick + 1, 0.05)
    for (const w of s.workers) {
      if (s.traffic.occupants.get(index(s.changes.world, w.cell)) !== w) throw Error('overlap')
      if (w.next && (distance(w.cell, w.next) !== 1 || s.traffic.inbound.get(index(s.changes.world, w.next)) !== w)) throw Error('bad edge')
      if (w.target && s.jobs.spots.get(index(s.changes.world, w.target)) !== w.jobId) throw Error('work spot ownership')
    }
  }
}

test('A: spawns 20 connected workers, patrols deterministically across frame cadences and pauses', () => {
  function run(rate: number) {
    const c = new WorldChanges(generateWorld(240618)), s = new WorkerSystem(c)
    const sim = new Simulation(c.world, [s])
    expect(s.workers).toHaveLength(20)
    for (const w of s.workers) {
      expect(s.finder.find({ start: w.cell, target: { buildingId: 1 } }).path).toBeTruthy()
    }
    sim.speed = 0
    sim.advance(1)
    expect(s.tick).toBe(0)
    sim.speed = 2
    for (let i = 0; i < rate * 7; i++) sim.advance(1 / rate)
    expect(s.tick).toBe(280)
    expect(s.jobs.completed).toBeGreaterThan(20)
    expect(s.workers.every(w => w.walk > 0)).toBe(true)
    return s.workers
  }
  expect(run(30)).toEqual(run(60))
})

test.each(['tree', 'stone'] as const)('B/C: visits an adjacent %s work site without consuming or creating goods', kind => {
  const c = plain(), target = cell(6, 3)
  c.setResource(target, { kind, amount: 7 })
  const s = manual(c, [cell(1, 3)])
  const w = s.workers[0]
  const j = s.jobs.add({ kind, cell: target }, 0)
  step(s)
  expect(w.state).toBe('Moving')
  expect(distance(j.spot!, target)).toBe(1)
  step(s, 20)
  expect(w.state).toBe('Working')
  expect(w.cell).toEqual(j.spot)
  step(s, 5)
  expect(s.jobs.completed).toBe(1)
  expect(s.active).toBe(0)
  expect(c.world.resources.get(index(c.world, target))?.amount).toBe(7)
  expect(c.world.goods.size).toBe(0)
})

test('D: closes the in-flight edge, recovers, and follows a new route around the barrier', () => {
  const c = plain(), s = manual(c, [cell(1, 3)]), w = s.workers[0]
  const target = cell(6, 3)
  s.jobs.add({ kind: 'move', cell: target }, 0)
  step(s, 3)
  const barrier = w.next!
  c.setBarrier(barrier, true)
  step(s)
  expect(w.state).toBe('Recovering')
  expect(s.traffic.inbound.size).toBe(0)
  step(s, 10)
  expect(w.path).not.toContainEqual(barrier)
  step(s, 50)
  expect(w.cell).toEqual(target)
  expect(s.recovered).toBe(1)
})

test('E: four oncoming units pass in a single-cell corridor with no duplicate occupation', () => {
  const c = plain(11, 1)
  const s = manual(c, [0, 2, 8, 10].map(x => cell(x, 0)))
  for (const w of s.workers) {
    w.state = 'SeekingJob'
    const j = s.jobs.add({ kind: 'move', cell: cell(10 - w.cell.col, 0) }, 0)
    expect(s.jobs.claim(j, w, 0)).toBe(true)
  }
  step(s, 230)
  expect(s.jobs.completed).toBe(4)
  expect(s.traffic.passes).toBeGreaterThan(0)
  expect(s.traffic.inbound.size).toBe(0)
})

test('F: removed target cancels even if restored before tick, releases a queued request and spot', () => {
  const c = plain(), p = cell(7, 4)
  c.setResource(p, { kind: 'tree', amount: 2 })
  const s = manual(c, [cell(0, 3), cell(0, 4)], 1)
  const j = s.jobs.add({ kind: 'tree', cell: p }, 0)
  s.jobs.add({ kind: 'move', cell: cell(8, 1) }, 0, 5)
  step(s)
  expect(s.routes.size).toBe(1)
  expect(s.workers.find(w => w.jobId === j.id)?.state).toBe('WaitingPath')
  c.setResource(p, null)
  c.setResource(p, { kind: 'tree', amount: 2 })
  step(s)
  expect(s.routes.cancelled).toBe(1)
  expect(s.jobs.all.has(j.id)).toBe(false)
  expect(s.jobs.spots.has(index(c.world, j.spot!))).toBe(false)
  expect(s.routes.size).toBe(0)
})

test('G: queues competing return trips, one owner per entrance and fair rotation', () => {
  const c = plain()
  c.addBuilding(building)
  const s = manual(c, [cell(0, 4), cell(7, 5), cell(5, 6)])
  for (let i = 0; i < 5; i++) s.jobs.add({ kind: 'return', buildingId: building.id }, 0)
  step(s)
  expect(s.active).toBe(1)
  expect(s.workers.some(w => w.state === 'Returning')).toBe(true)
  step(s, 300)
  expect(s.jobs.completed).toBe(5)
  expect(s.workers.every(w => w.lastJob > 0)).toBe(true)
  expect(s.active).toBe(0)
})

test('H: teardown drops pending paths, tasks, units, reservations and old listeners', () => {
  const c = plain(), s = manual(c, [cell(1, 1), cell(1, 2)], 1)
  for (let i = 0; i < 2; i++) s.jobs.add({ kind: 'move', cell: cell(7, i) }, 0)
  step(s)
  expect(s.routes.size).toBe(1)
  s.destroy()
  c.setBarrier(cell(3, 1), true)
  expect([s.routes.size, s.jobs.all.size, s.active, s.workers.length, s.traffic.occupants.size, s.traffic.inbound.size]).toEqual([0, 0, 0, 0, 0, 0])
})

test('unreachable jobs give up after bounded retries and release their slot', () => {
  const c = plain(7, 1), s = manual(c, [cell(0, 0)])
  c.setBarrier(cell(3, 0), true)
  s.jobs.add({ kind: 'move', cell: cell(6, 0) }, 0)
  step(s, 90)
  expect(s.jobs.failed).toBe(1)
  expect(s.active).toBe(0)
  expect(s.routes.processed).toBe(1 + s.config.maxRetries)
})

test('an explicit order is applied on tick, only to the selected worker, and can be cancelled in the entrance queue', () => {
  const c = plain()
  c.addBuilding(building)
  const s = manual(c, [cell(0, 4), cell(5, 6)])
  const [a, b] = s.workers
  const order = { kind: 'return', buildingId: building.id } as const
  s.order(a, order)
  s.order(b, order)
  expect(s.active).toBe(0)
  step(s)
  expect(a.state).toBe('Returning')
  expect(s.pending(b)?.assignee).toBe(b.id)
  s.order(b, null)
  step(s)
  expect(s.pending(b)).toBeUndefined()
  expect(s.jobs.all.size).toBe(1)
  s.order(a, { kind: 'move', cell: cell(1, 1) })
  step(s, 50)
  expect(a.cell).toEqual(cell(1, 1))
  expect(s.jobs.completed).toBe(1)
})

test('waiting requests are bounded each tick even when 1000 real workers spawn at once', () => {
  const c = new WorldChanges(generateWorld(240618))
  const s = new WorkerSystem(c, { count: 1000 })
  expect(s.workers).toHaveLength(1000)
  expect(s.workers.filter(w => w.delay <= 1)).toHaveLength(s.config.pathBudget)
  for (const w of s.workers) w.delay = 0 // force a burst well above the normal stagger
  step(s)
  expect(s.routes.lastCount).toBe(s.config.pathBudget)
  expect(s.routes.size).toBeGreaterThan(900)
  step(s, 120)
  expect(s.routes.processed).toBeGreaterThanOrEqual(1000)
  expect(s.workers.every(w => w.lastJob > 0)).toBe(true)
  expect(s.arrived).toBeGreaterThan(0)
})

test('manual cancellation aborts a moving pair safely and subsequent job wins', () => {
  const c = plain(5, 1), s = manual(c, [cell(1, 0), cell(2, 0)])
  const [a, b] = s.workers
  a.state = b.state = 'SeekingJob'
  const job = s.jobs.add({ kind: 'move', cell: b.cell }, 0)
  expect(s.jobs.claim(job, a, 0)).toBe(true)
  expect(s.jobs.claim(job, b, 0)).toBe(false)
  step(s, 7)
  expect(a.passing).toBe(true)
  s.cancel(job.id)
  expect(s.traffic.inbound.size).toBe(0)
  expect(a.jobId).toBeUndefined()
  s.jobs.add({ kind: 'move', cell: cell(4, 0) }, s.tick)
  step(s, 80)
  expect(s.jobs.completed).toBe(1)
})

test('terrain speed, budget, FIFO wait, and static cache survive dynamic motion', () => {
  const c = plain()
  c.world.tiles[index(c.world, cell(1, 5))].terrain = 'sand'
  const s = manual(c, [cell(0, 1), cell(0, 5)], 1)
  const query = { start: cell(0, 1), target: cell(6, 1) }
  s.jobs.add({ kind: 'move', cell: query.target }, 0)
  s.jobs.add({ kind: 'move', cell: cell(6, 5) }, 0)
  step(s)
  const first = s.workers[0].progress
  expect(s.routes.lastCount).toBe(1)
  step(s)
  expect(s.routes.lastWaits).toEqual([1])
  expect(s.workers[1].progress).toBeLessThan(first)
  step(s, 12)
  expect(s.finder.find(query).hit).toBe(true)
})
