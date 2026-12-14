import { expect, test } from 'vitest'
import { WorldChanges } from '../../src/world/changes'
import { generateWorld } from '../../src/world/generate'
import { index, neighbors } from '../../src/world/hex'
import { WorkerSystem } from '../../src/simulation/workers/system'
import { Worker, type Profession } from '../../src/simulation/workers/model'
import { Logistics } from '../../src/simulation/logistics/system'
import { quantities, materials, sum } from '../../src/simulation/logistics/inventory'
import { type Plan } from '../../src/simulation/construction/placement'
import { Simulation } from '../../src/simulation/systems'
import { scenario, schedule } from '../../scripts/construction-scenario'
import { cell, plain } from './fixture'
import defs from '../../src/data/buildings.json'

const point = cell(12, 5)
function fixture(roles: Profession[] = ['builder','builder','porter','porter','porter','general']) {
  const changes = plain(20, 14)
  for (const t of changes.world.tiles) changes.setOwner(t, 1)
  changes.addBuilding({ id: 1, kind: 'hall', owner: 1, ...cell(2, 5), footprint: [cell(2, 5)], entrances: [cell(3, 5)] })
  const workers = roles.map((role, i) => {
    const w = new Worker(i + 1, 1, cell(4, 2 + i), 5)
    w.profession = role
    return w
  })
  const s = new WorkerSystem(changes, {}, workers)
  s.autonomous = false
  return new Logistics(s, {})
}

function check(l: Logistics) {
  l.ledger.verify()
  l.shipping.audit()
  for (const a of l.construction.sites.values()) {
    if (a.jobs.size > defs[a.building.kind].builders) throw Error('Too many builders')
    for (const id of a.jobs) {
      const j = l.s.jobs.all.get(id)
      if (!j?.spot || l.s.jobs.spots.get(index(l.s.changes.world, j.spot)) !== id) throw Error('Lost work spot')
    }
  }
}
function step(l: Logistics, n = 1) {
  for (let i = 0; i < n; i++) {
    l.s.update(l.s.changes.world, l.s.tick + 1, .05)
    check(l)
  }
}
function until(l: Logistics, predicate: () => boolean, limit = 4000) {
  for (let i = 0; i < limit && !predicate(); i++) step(l)
  expect(predicate()).toBe(true)
}
function give(l: Logistics) {
  for (const [i,kind] of (['log','stone','plank'] as const).entries()) l.s.changes.setGoods(cell(6, 3+i), {kind, amount: 8})
}
function plan(l: Logistics, kind: Plan = 'lodge') {
  l.construction.place(kind, point)
  step(l)
  const site = l.construction.sites.get(2)!
  expect(site.state).toBe('Planned')
  return site
}

test('A: first logging camp, real grading, timed work and a configurable harvesting hub', () => {
  const l = new Logistics(new WorkerSystem(new WorldChanges(generateWorld(240618))))
  expect(schedule(l, 'lodge')).toBe(true)
  step(l)
  const a = l.construction.sites.get(2)!
  const states = new Set(), stages = new Set()
  until(l, () => { states.add(a.state); stages.add(a.building.stage); return a.state === 'Completed' })
  expect([...states]).toEqual(['Planned','Clearing','WaitingMaterials','Ready','Building','Completed'])
  expect([...stages]).toEqual(['foundation','frame','walls','roof',undefined])
  expect(l.ledger.built).toEqual(quantities(defs.lodge.cost))
  expect(l.ledger.external.log).toBe(0)
  expect(l.stores).toHaveLength(1)
  l.construction.request(2, 'range', 3)
  step(l)
  expect(a.range).toBe(3)
  expect(a.jobs.size).toBe(0)
})

test('B/C: validate territory, terrain, slope, reservation, resources, doors, occupancy and piles without erasing anything', () => {
  const l = fixture()
  const { s, construction: c } = l, { changes } = s
  const why = () => c.preview('mill', point).reason
  expect(why()).toBe('')
  expect(c.preview('mill', cell(0,0)).reason).toMatch(/邊界/)
  expect(c.preview('house', cell(2,5)).reason).toMatch(/重疊/)
  expect(c.preview('house', cell(3,5)).reason).toMatch(/入口/)
  expect(c.preview('house', s.workers[0].cell).reason).toMatch(/工人/)
  changes.setOwner(point, 2)
  expect(why()).toMatch(/領土/)
  changes.setOwner(point, 1)
  changes.setResource(point, { kind: 'tree', amount: 5 })
  expect(why()).toMatch(/樹木/)
  changes.setResource(point, null)
  changes.setGoods(point, {kind:'log',amount:3})
  c.place('mill', point)
  step(l)
  expect(c.sites.size).toBe(0)
  expect(why()).toMatch(/物資/)
  expect(l.ledger.balance('log').ground).toBe(3)
  changes.setGoods(point,null)
  for (const height of [0,10,5.5]) {
    changes.setElevation(point, height)
    if (height > 0) changes.setOwner(point, 1)
    expect(why()).toMatch(/坡度|水域/)
  }
  changes.setElevation(point,3)
  changes.setOwner(point,1)
  plan(l)
  expect(why()).toMatch(/重疊/)
})

test('D: time alone cannot grade, supply or finish a building', () => {
  const empty = fixture([])
  const idle = plan(empty)
  step(empty,500)
  expect(idle.level).toBe(0)
  const l = fixture(['builder'])
  const a = plan(l)
  step(l, 1000)
  expect(a.state).toBe('WaitingMaterials')
  expect(a.work).toBe(0)
})

test('E/F/G/H: compete, saw logs, build all six types and distribute to additional depots', () => {
  const l = new Logistics(new WorkerSystem(new WorldChanges(generateWorld(240618))))
  const run = scenario(l, 'town')
  const flows = new Set<string>()
  let simultaneous = false
  for (let i=0; i<12000; i++) {
    step(l)
    run()
    const active = [...l.shipping.active.values()]
    if (new Set(active.filter(t => t.store.port === 'site').map(t => t.store.id)).size > 1) simultaneous = true
    for (const t of active) flows.add((t.source && 'inventory' in t.source ? t.source.inventory.port : 'ground') + '-' + t.store.port)
  }
  expect(simultaneous).toBe(true)
  expect(l.construction.completed).toBe(7)
  expect(l.ledger.processed.plank).toBe(l.ledger.ingredients.log)
  expect(l.ledger.built.plank).toBe(30)
  expect(l.ledger.produced.plank).toBe(0)
  expect(l.stores).toHaveLength(3)
  expect(l.stores.slice(1).some(p => sum(p.stock)>0)).toBe(true)
  for (const route of ['ground-warehouse','ground-site','warehouse-site','warehouse-input','output-site','output-warehouse'])
    expect(flows.has(route), route).toBe(true)
}, 30000)

test.each(['before','transit','partial','building'] as const)('I: %s cancellation releases claims only once and refunds correctly', phase => {
  const l = fixture()
  const a = plan(l)
  if (phase !== 'before') {
    give(l)
    if (phase === 'transit') until(l, () => [...l.shipping.active.values()].some(t => t.store === a.materials && t.worker.cargo))
    if (phase === 'partial') until(l, () => sum(a.materials.stock) > 0)
    if (phase === 'building') until(l, () => a.state === 'Building')
  }
  const old = l.ledger.balance('log').actual
  l.construction.request(2,'remove')
  l.construction.request(2,'remove')
  step(l)
  expect(a.state).toBe('Cancelled')
  expect(l.construction.cancelled).toBe(1)
  expect(a.jobs.size + a.materials.reserved).toBe(0)
  expect(l.s.changes.buildingAt(point)).toBeUndefined()
  expect(l.ledger.balance('log').actual).toBe(old + (phase === 'building' ? 2 : 0))
  step(l,100)
})

test.each(['depot','mill'] as const)('J: recover %s assets atomically, reject a blocked refund then release all claims', kind => {
  const l = fixture()
  const a = plan(l,kind)
  give(l)
  until(l, () => a.state === 'Completed')
  const ports = l.ports.filter(p => p.active && p.building === a.building)
  if (kind === 'depot') {
    l.s.changes.setGoods(cell(14,6), {kind:'stone',amount:5})
    until(l, () => !!ports[0].stock.stone)
  } else {
    until(l, () => !!ports[0].stock.log && !!ports[1].stock.plank)
  }
  const original = materials.map(k => l.ledger.balance(k).actual)
  for (const p of a.building.entrances) l.s.changes.setBarrier(p,true)
  l.construction.request(2,'remove')
  step(l)
  expect(l.construction.message).toMatch(/空間/)
  expect(a.state).toBe('Completed')
  l.s.changes.clearBarriers()
  l.construction.request(2,'remove')
  step(l)
  expect(l.construction.demolished).toBe(1)
  for (const p of ports) expect(p.reserved + p.withdrawals.size + sum(p.stock)).toBe(0)
  materials.forEach((k,i) => expect(l.ledger.balance(k).actual).toBe(original[i]+Math.floor(a.paid[k]/2)))
})

test('K: concurrent loaded approaches, fair service and no lingering reservations', () => {
  const l = fixture()
  give(l)
  until(l, () => [...l.shipping.active.values()].filter(t => t.worker.cargo && t.phase === 'carrying' && t.job).length >= 2)
  until(l, () => l.shipping.completed === 24)
  expect(l.stores[0].reserved).toBe(0)
  expect(l.s.jobs.spots.size).toBe(0)
})

test('L/M: pause, priority, speeds, cancellation during world change and independent rebuild', () => {
  const l = fixture()
  const sim = new Simulation(l.s.changes.world,[l.s])
  l.construction.place('lodge', point)
  sim.advance(.05)
  const a = l.construction.sites.get(2)!
  l.construction.request(2,'pause')
  l.construction.request(2,'priority',2)
  sim.speed = 0
  sim.advance(1)
  expect(a.paused).toBe(false)
  for (const speed of [1,2,4] as const) {
    sim.speed = speed
    const before = l.s.tick
    sim.advance(.05)
    expect(l.s.tick - before).toBe(speed)
    check(l)
  }
  expect(a.priority).toBe(2)
  expect(a.level).toBe(0)
  l.construction.request(2,'pause')
  give(l)
  until(l, () => a.materials.reserved > 0)
  l.s.destroy()
  expect(a.materials.reserved + a.jobs.size + l.shipping.active.size + l.construction.sites.size).toBe(0)
  const fresh = fixture()
  check(fresh)
  expect(fresh.construction.last).toBe(0)
})

test('a real single blocked approach cannot be used for construction', () => {
  const l = fixture()
  const entry = l.construction.preview('house',point).building.entrances[0]
  for (const p of neighbors(l.s.changes.world,entry)) if (p.row !== point.row || p.col !== point.col) l.s.changes.setBarrier(p,true)
  expect(l.construction.preview('house',point).reason).toMatch(/封閉/)
  check(l)
})

test('a mill without any eligible operator cannot book inputs or start converting raw material', () => {
  const l = fixture(['builder','porter','porter'])
  const a = plan(l, 'mill')
  give(l)
  until(l, () => a.work === defs.mill.work - 1)
  const cancelled = l.s.jobs.cancelled
  until(l, () => a.state === 'Completed')
  expect(l.s.jobs.cancelled).toBe(cancelled)
  step(l,300)
  const supply = l.ports.find(p => p.port === 'input')!
  expect(a.operators.size).toBe(0)
  expect(supply.reserved + sum(supply.stock) + a.batches).toBe(0)
  expect(() => l.s.changes.removeBuilding(a.building.id)).toThrow(/refund/)
  check(l)
})

test('a blocked work spot interrupts the builder and cleanup releases the reservation before retry', () => {
  const l = fixture(['builder'])
  const a = plan(l)
  const w = l.s.workers[0]
  until(l, () => !!w.next)
  const spot = w.target!
  l.s.changes.setBarrier(spot,true)
  step(l)
  expect(l.s.jobs.spots.has(index(l.s.changes.world, spot))).toBe(false)
  expect(a.level).toBe(0)
  until(l, () => a.state === 'WaitingMaterials')
  expect(a.jobs.size).toBe(0)
})

test('a narrow passage has no waiting bay, yet a distant porter never holds its service door', () => {
  const c = plain(15,1)
  const entry = cell(13,0)
  c.addBuilding({id:1,kind:'hall',owner:1,...cell(14,0),footprint:[cell(14,0)],entrances:[entry]})
  c.setGoods(cell(2,0),{kind:'log',amount:1})
  const w = new Worker(1,1,cell(0,0),4)
  const l = new Logistics(new WorkerSystem(c,{},[w]),{porter:1})
  l.s.autonomous = false
  until(l, () => {
    if (w.cell.col < 12 && l.s.jobs.spots.has(index(c.world,entry))) throw Error('Premature gate lock')
    return l.shipping.completed > 0
  })
  expect(l.stores[0].stock.log).toBe(1)
})

test('dual doors can receive two loads concurrently and a blocked door leaves its sibling operational', () => {
  const l = fixture(['porter','porter','porter'])
  const changes = l.s.changes
  changes.removeBuilding(1)
  const left = cell(3,4), right = cell(3,5)
  changes.addBuilding({id:2,kind:'depot',owner:1,...cell(2,5),footprint:[cell(2,5)],entrances:[left,right]})
  give(l)
  const held = () => [left,right].every(p => l.s.jobs.spots.has(index(changes.world,p)))
  until(l,held)
  changes.setBarrier(left,true)
  until(l, () => l.shipping.completed === 24)
  expect(l.stores[1].reserved).toBe(0)
  expect(l.shipping.history.filter(t => t.phase === 'completed').every(t => t.entrance.row === right.row)).toBe(true)
})
