import { quantities } from '../../src/simulation/logistics/inventory'
import { expect, test } from 'vitest'
import { cell, plain } from './fixture'
import { index, neighbors, type Cell } from '../../src/world/hex'
import { generateWorld } from '../../src/world/generate'
import { WorldChanges } from '../../src/world/changes'
import { WorkerSystem } from '../../src/simulation/workers/system'
import { Worker, type Profession } from '../../src/simulation/workers/model'
import { Logistics } from '../../src/simulation/logistics/system'
import { Simulation } from '../../src/simulation/systems'
import { random } from '../../src/core/random'
import type { Building, Material } from '../../src/world/model'
import rules from '../../src/data/logistics.json'

const hall = (id = 1, row = 3): Building => ({
  id, kind: 'hall', owner: 1, ...cell(10, row), footprint: [cell(10, row)], entrances: [cell(9, row)],
})
const pile = cell(3, 3)
function fixture(roles: Profession[] = ['porter'], goods = 1, kind: Material = 'log', second = false) {
  const c = plain(12, 7)
  for (const tile of c.world.tiles) c.setOwner(tile, 1)
  c.addBuilding(hall())
  if (second) c.addBuilding(hall(2, 6))
  if (goods) c.setGoods(pile, { amount: goods, kind })
  const workers = roles.map((role, i) => {
    const w = new Worker(i + 1, 1, cell(0, 3 + i), 4)
    w.profession = role
    return w
  })
  const s = new WorkerSystem(c, {}, workers)
  s.autonomous = false
  return new Logistics(s, {})
}
function step(l: Logistics, n = 1) {
  const { s } = l
  for (let i = 0; i < n; i++) {
    s.update(s.changes.world, s.tick + 1, .05)
    l.ledger.verify()
    for (const t of l.shipping.active.values()) {
      if (!t.store.receipts.has(t.id)) throw Error('missing receipt')
      if (t.sourceReserved && !t.source?.reserved) throw Error('missing source reservation')
    }
  }
}
function until(l: Logistics, predicate: () => boolean, limit = 500) {
  for (let i = 0; i < limit && !predicate(); i++) step(l)
  expect(predicate()).toBe(true)
}
const ground = (l: Logistics, p = pile) => l.s.changes.world.goods.get(index(l.s.changes.world, p))

test('A: twenty real workers convert owned resources into delivered materials, including the carrier leg', () => {
  const s = new WorkerSystem(new WorldChanges(generateWorld(240618)))
  const l = new Logistics(s)
  for (const [role, n] of Object.entries(rules.staff)) expect(s.workers.filter(w => w.profession === role)).toHaveLength(n)
  step(l, 1200)
  for (const k of ['log', 'stone'] as const) {
    expect(l.ledger.delivered[k]).toBeGreaterThan(0)
    expect(l.ledger.extracted[k]).toBe(l.ledger.produced[k])
  }
  expect(l.ledger.errors).toBe(0)
})

test.each(['log', 'stone'] as const)('B/C: timed %s harvest depletes and opens a cell, only capable workers deliver', kind => {
  const spec = rules.materials[kind]
  const l = fixture([spec.profession as Profession, 'porter', 'general'], 0)
  const { s } = l
  s.changes.setResource(pile, { kind: spec.source as 'tree' | 'stone', amount: 1 })
  until(l, () => s.workers[0].state === 'Working')
  step(l, spec.workTicks - 1)
  expect(l.ledger.produced[kind]).toBe(0)
  expect(s.jobs.policy.canStand(pile)).toBe(false)
  step(l)
  expect(s.jobs.policy.canStand(pile)).toBe(true)
  expect(l.ledger.balance(kind).ground).toBe(1)
  until(l, () => l.ledger.delivered[kind] === 1)
  expect(l.shipping.history[0].worker.profession).toBe('porter')
  expect(s.workers[2].lastJob).toBe(0)
})

test('no legal pile space leaves the entire resource untouched until space is freed', () => {
  const l = fixture(['forester'], 0)
  const { s } = l
  s.changes.setResource(pile, { kind: 'tree', amount: 2 })
  until(l, () => s.workers[0].state === 'Working')
  const pos = s.workers[0].cell
  for (const p of [pos, ...neighbors(s.changes.world, pos)]) {
    if (s.jobs.policy.canStand(p)) s.changes.setGoods(p, { kind: 'stone', amount: rules.pileLimit })
  }
  step(l, 130)
  expect(l.ledger.produced.log).toBe(0)
  expect(s.changes.world.resources.get(index(s.changes.world, pile))!.amount).toBe(2)
  expect(() => s.changes.setGoods(pos, { kind: 'log', amount: 1 })).toThrow()
  s.changes.setGoods(pos, null)
  step(l, 10)
  expect(ground(l, pos)?.amount).toBe(1)
})

test('D: last unit is exclusively reserved, pickup and delivery replays are harmless', () => {
  const l = fixture(['porter', 'porter', 'porter'])
  step(l, 3)
  const [t] = l.shipping.active.values()
  expect(ground(l)).toMatchObject({ reserved: 1, amount: 1 })
  expect(l.shipping.active.size).toBe(1)
  expect(l.shipping.pickup(t.id, t.worker)).toBe(false)
  until(l, () => !!t.worker.cargo)
  expect(ground(l)).toBeUndefined()
  expect(l.shipping.pickup(t.id, t.worker)).toBe(false)
  expect(l.shipping.deliver(t.id, t.worker)).toBe(false)
  until(l, () => l.shipping.completed === 1)
  expect(l.shipping.deliver(t.id, t.worker)).toBe(false)
  expect(l.stores[0].stock.log).toBe(1)
  l.ledger.verify()
})

test('E: cancellation on both sides of pickup is idempotent, retained cargo can be dispatched again', () => {
  const l = fixture()
  step(l, 4)
  const [first] = l.shipping.active.values()
  l.cancel(first.id); l.cancel(first.id)
  step(l)
  expect(ground(l)).toMatchObject({ reserved: 0, amount: 1 })
  expect(l.stores[0].reserved).toBe(0)
  const w = l.s.workers[0]
  until(l, () => !!w.cargo && !!w.next)
  const id = l.shipping.get(w)!.id
  l.cancel(id); l.cancel(id)
  step(l)
  expect(w.cargo?.amount).toBe(1)
  expect(l.shipping.cancelled).toBe(2)
  expect(l.stores[0].reserved).toBe(0)
  until(l, () => l.shipping.completed === 1)
  expect(w.cargo).toBeNull()
})

test('F: cargo survives a mid-edge closure and reroutes under the carrier profile', () => {
  const l = fixture()
  const w = l.s.workers[0]
  until(l, () => w.profile === 'carrier' && !!w.next)
  l.s.changes.setBarrier(w.next!, true)
  step(l)
  expect(w.state).toBe('Recovering')
  expect(w.cargo?.amount).toBe(1)
  until(l, () => l.shipping.completed === 1)
  expect(w.profile).toBe('walker')
})

test('G: two piles compete for one final slot, higher priority wins, full warehouse never overbooks', () => {
  const l = fixture(['porter', 'porter'])
  l.stores[0].capacity = 1
  l.s.changes.setGoods(cell(2, 4), { kind: 'stone', amount: 1 })
  l.shipping.priorities.stone = 5
  step(l, 2)
  expect(l.stores[0].reserved).toBe(1)
  expect(ground(l)?.reserved).toBe(0)
  step(l, 200)
  expect(l.stores[0].stock).toEqual(quantities({ stone: 1 }))
  expect(l.stores[0].available).toBe(0)
  expect(ground(l)?.amount).toBe(1)
})

test.each([true, false])('H: removing the warehouse with an alternative = %s', second => {
  const l = fixture(['porter'], 1, 'log', second)
  const w = l.s.workers[0]
  until(l, () => !!w.cargo && !!w.next)
  l.s.changes.removeBuilding(1)
  step(l, 200)
  expect(l.stores[0].reserved).toBe(0)
  if (second) expect(l.stores[1].stock.log).toBe(1)
  else expect(w.cargo?.amount).toBe(1)
})

test('I: a rock-only crossing accepts walkers but preflight prevents an impossible pickup', () => {
  const l = fixture()
  const { changes: c, finder } = l.s
  for (let row = 0; row < 7; row++) {
    for (let col = 0; col < 12; col++) c.setElevation(cell(col, row), 5.9)
    c.setElevation(cell(6, row), 7)
  }
  const route = { start: pile, target: cell(9, 3) }
  expect(finder.find(route).path).toBeTruthy()
  expect(finder.find({ ...route, profile: 'carrier' }).path).toBeNull()
  step(l, 100)
  expect(l.shipping.failed).toBeGreaterThan(0)
  expect(ground(l)?.amount).toBe(1)
  expect(l.s.workers[0].cargo).toBeNull()
})

test('J: paused simulation and world replacement retain no stale requests or reservations', () => {
  const l = fixture()
  const sim = new Simulation(l.s.changes.world, [l.s])
  sim.advance(.1)
  sim.speed = 0
  sim.advance(2)
  expect(l.s.tick).toBe(2)
  expect(ground(l)?.reserved).toBe(1)
  l.ledger.verify()
  l.s.destroy()
  expect(l.shipping.active.size).toBe(0)
  expect(ground(l)?.reserved).toBe(0)
  expect(l.s.routes.size).toBe(0)
  const fresh = fixture()
  expect(fresh.shipping.active.size).toBe(0)
  fresh.ledger.verify()
})

test('removed source cancels its receipt, replacements have new identity, editor withdrawal is explicit', () => {
  const l = fixture()
  step(l, 4)
  const id = ground(l)!.id
  l.s.changes.setGoods(pile, null)
  l.s.changes.setGoods(pile, { kind: 'stone', amount: 1 })
  step(l)
  expect(ground(l)!.id).not.toBe(id)
  expect(l.ledger.consumed.log).toBe(1)
  expect(l.stores[0].reserved).toBe(0)
})

test('seeded perturbations, duplicate cancellations and blocked entrance preserve every unit', () => {
  const l = fixture(['porter', 'porter', 'porter'], 8)
  const c = l.s.changes
  const cells: Cell[] = [cell(5, 3), cell(6, 4), cell(9, 3), cell(8, 2)]
  for (let i = 0; i < 800; i++) {
    const p = cells[Math.floor(random(42, i, 7) * cells.length)]
    if (random(42, i, 6) < .05) c.setBarrier(p, !c.world.barriers.has(index(c.world, p)))
    if (random(42, i, 8) < .02) for (const id of l.shipping.active.keys()) { l.cancel(id); l.cancel(id) }
    step(l)
  }
  c.clearBarriers()
  step(l, 1500)
  expect(l.stores[0].stock.log).toBe(8)
  expect(l.ledger.errors).toBe(0)
})

test('the last natural unit has one extractor and identical output can merge up to its cap', () => {
  const l = fixture(['forester', 'forester', 'forester'], 0)
  const { s } = l
  s.changes.setResource(pile, { kind: 'tree', amount: 1 })
  until(l, () => s.workers.some(w => w.state === 'Working'))
  expect(s.active).toBe(1)
  const w = s.workers.find(w => w.state === 'Working')!
  const drop = neighbors(s.changes.world, w.cell).find(p => s.jobs.policy.canStand(p))!
  s.changes.setGoods(drop, { kind: 'log', amount: 7 })
  const id = ground(l, drop)?.id
  step(l, 200)
  expect(l.ledger.produced.log).toBe(1)
  expect(ground(l, drop)).toMatchObject({ id, amount: 8, reserved: 0 })
  expect(s.changes.world.goods.size).toBe(1)
})

test('losing ownership or removing a harvesting target interrupts work with zero output', () => {
  const l = fixture(['quarrier'], 0)
  const { s } = l
  s.changes.setResource(pile, { kind: 'stone', amount: 2 })
  until(l, () => s.workers[0].state === 'Working')
  s.changes.setOwner(pile, 2)
  step(l, 150)
  expect(l.ledger.produced.stone).toBe(0)
  s.changes.setOwner(pile, 1)
  until(l, () => s.workers[0].state === 'Working')
  s.changes.setResource(pile, null)
  step(l, 150)
  expect(l.ledger.produced.stone).toBe(0)
  expect(s.active).toBe(0)
})

test('retry exhaustion releases the receipt and keeps the load until a corridor opens', () => {
  const l = fixture()
  const { s } = l, w = s.workers[0]
  until(l, () => !!w.cargo && !!w.next)
  for (let row = 0; row < 7; row++) s.changes.setBarrier(cell(5, row), true)
  until(l, () => l.shipping.history.some(t => t.reason === '無路或重試用盡'))
  expect(w.cargo?.amount).toBe(1)
  expect(l.stores[0].reserved).toBe(0)
  step(l, 80)
  expect(l.stores[0].stock.log).toBe(0)
  s.changes.clearBarriers()
  until(l, () => l.stores[0].stock.log === 1)
})

test('an invalidated loaded path is checked again before the physical handoff', () => {
  const l = fixture()
  const { s } = l
  until(l, () => s.workers[0].state === 'Working')
  for (let row = 0; row < 7; row++) s.changes.setBarrier(cell(5, row), true)
  step(l, rules.pickupTicks + 1)
  expect(ground(l)).toMatchObject({ amount: 1, reserved: 0 })
  expect(s.workers[0].cargo).toBeNull()
  expect(l.shipping.failed).toBe(1)
})

test('retired inventory stays accounted for and cannot receive a replay after removal', () => {
  const l = fixture()
  until(l, () => l.shipping.completed > 0)
  const receipt = l.shipping.history[0]
  l.s.changes.removeBuilding(1)
  step(l)
  expect(l.stores[0].active).toBe(false)
  expect(l.ledger.balance('log')).toMatchObject({ actual: 1, stored: 1 })
  expect(l.stores[0].receive(receipt.id, 'log', 1)).toBe(false)
  l.ledger.verify()
})

test('the ledger rejects independently introduced losses and invalid units', () => {
  const l = fixture()
  expect(() => l.s.changes.setGoods(pile, { kind: 'log', amount: 0.5 })).toThrow()
  expect(l.stores[0].book(1, 'log', -1)).toBe(false)
  expect(l.stores[0].book(1, 'log', 0.5)).toBe(false)
  // Simulate a faulty inventory writer to prove that reconciliation catches it.
  l.stores[0].stock.log++
  expect(() => l.ledger.verify()).toThrow(/conservation/)
  expect(l.ledger.errors).toBe(1)
})

test('waiting demand retains its transport ID and aging wins over fresh high priority bids', () => {
  const l = fixture()
  const other = cell(3, 4)
  l.s.changes.setGoods(other, { kind: 'stone', amount: 8 })
  l.shipping.priorities.log = 1
  l.shipping.priorities.stone = 3
  step(l, 2)
  const bid = l.shipping.pending.get(ground(l)!.id)!
  expect(bid.phase).toBe('waiting')
  expect(ground(l)?.reserved).toBe(0)
  until(l, () => l.shipping.active.has(bid.id), 800)
  expect(l.shipping.active.get(bid.id)?.kind).toBe('log')
  expect(ground(l, other)?.amount).toBeGreaterThan(0)
})

test('a rebuilt warehouse has a new identity even if its building number is reused', () => {
  const l = fixture()
  const c = l.s.changes
  c.removeBuilding(1)
  c.addBuilding(hall())
  expect(l.stores[1].id).not.toBe(l.stores[0].id)
  step(l, 150)
  expect(l.stores[0].stock.log).toBe(0)
  expect(l.stores[1].stock.log).toBe(1)
})
