import { expect, test } from 'vitest'
import config from '../../src/data/economy.json'
import defs from '../../src/data/buildings.json'
import { generateWorld } from '../../src/world/generate'
import { WorldChanges } from '../../src/world/changes'
import { distance, index, neighbors, type Cell } from '../../src/world/hex'
import type { Building, Material } from '../../src/world/model'
import { Worker, type Profession } from '../../src/simulation/workers/model'
import { WorkerSystem } from '../../src/simulation/workers/system'
import { Logistics } from '../../src/simulation/logistics/system'
import { Ledger, materials, quantities, sum, Warehouse } from '../../src/simulation/logistics/inventory'
import { recipes, roles, toolFor, type Recipe } from '../../src/simulation/economy/recipes'
import { Simulation } from '../../src/simulation/systems'
import type { Plan } from '../../src/simulation/construction/placement'
import { economicOrders } from '../../scripts/economy-scenario'
import { cell, plain } from './fixture'

/** Physical starting piles are installed before opening the ledger. */
function setup(
  extra: Profession[] = ['general', 'general', 'general'],
  stock: Material[] = ['log', 'stone', 'plank']
) {
  const changes = plain(23, 19)
  for (const t of changes.world.tiles) changes.setOwner(t, 1)
  changes.addBuilding({
    id: 1,
    kind: 'hall',
    owner: 1,
    ...cell(2, 8),
    footprint: [cell(2, 8)],
    entrances: [cell(3, 8)],
  })
  stock.forEach((kind, i) => changes.setGoods(cell(5, 2 + i), { kind, amount: 8 }))
  const roster: Profession[] = ['builder', 'builder', 'porter', 'porter', 'porter', ...extra]
  const workers = roster.map((role, i) => {
    const w = new Worker(i + 1, 1, cell(4, 2 + i), 5)
    w.profession = role
    return w
  })
  return new Logistics(new WorkerSystem(changes, {}, workers), {}, true)
}

function audit(l: Logistics) {
  l.ledger.verify()
  l.shipping.audit()
  l.population!.verify()
  for (const [id, job] of l.cultivation!.claims) {
    const j = l.s.jobs.all.get(job)
    if (!j || !('plot' in j.task) || index(l.s.changes.world, j.task.plot) !== id)
      throw Error('Orphaned field reservation')
  }
}

function ticks(l: Logistics, n = 1) {
  while (n-- > 0) {
    l.s.update(l.s.changes.world, l.s.tick + 1, 0.05)
    audit(l)
  }
}

function until(l: Logistics, done: () => boolean, max = 6000) {
  while (!done() && max-- > 0) ticks(l)
  expect(done()).toBe(true)
}

function construct(l: Logistics, kind: Plan, p: Cell = cell(11, 8)) {
  expect(l.construction.preview(kind, p).reason).toBe('')
  l.construction.place(kind, p)
  ticks(l)
  const a = l.construction.sites.get(l.construction.last)!
  until(l, () => a.state === 'Completed')
  return a
}

test('version 2 opens more land without touching v1 relief, resource samples or initial balances', () => {
  for (const seed of [0, 240618, 4294967295]) {
    const old = generateWorld(seed),
      world = generateWorld(seed, 2)
    expect(old.generatorVersion).toBe(1)
    expect(world.generatorVersion).toBe(2)
    expect(world.tiles.filter((t) => t.owner).length).toBeGreaterThan(old.tiles.filter((t) => t.owner).length)
    expect(
      world.tiles.every((t, i) => t.elevation === old.tiles[i].elevation && t.terrain === old.tiles[i].terrain)
    ).toBe(true)
    expect([...world.resources.keys()]).toEqual([...old.resources.keys()])
    const l = new Logistics(new WorkerSystem(new WorldChanges(world)))
    expect(l.ledger.initial).toEqual(quantities({ ...config.opening, axe: 4, pickaxe: 4, hammer: 5 }))
    expect(l.population!.initial).toBe(20)
    expect(l.population!.counts().general).toBe(2)
    for (const w of l.s.workers) expect(w.tool).toBe(toolFor(w.profession))
    audit(l)
  }
})

test('each recipe matches a completed workplace, legal tools, integer batches and a viable input buffer', () => {
  expect(Object.keys(recipes)).toHaveLength(20)
  for (const [key, r] of Object.entries(recipes)) {
    expect(r.id).toBe(key)
    expect(defs[r.building]).toBeDefined()
    expect(roles).toContain(r.role)
    expect(r.tool || null).toBe(toolFor(r.role))
    expect(r.work).toBeGreaterThan(0)
    for (const [k, n] of Object.entries({ ...r.inputs, ...r.outputs })) {
      expect(materials).toContain(k)
      expect(Number.isSafeInteger(n) && n > 0).toBe(true)
    }
    expect(sum(quantities(r.inputs))).toBeLessThanOrEqual(r.inputCapacity)
    expect(sum(quantities(r.outputs))).toBeLessThanOrEqual(r.outputCapacity)
    if (!Object.keys(r.inputs).length) expect(['aquifer','shore']).toContain(r.condition)
  }
})

test('atomic multi-input and multi-output tickets reject partial results and duplicate settlement', () => {
  const changes = plain()
  const b: Building = {
    id: 2,
    kind: 'bakery',
    owner: 1,
    ...cell(4, 3),
    footprint: [cell(4, 3)],
    entrances: [cell(5, 3)],
  }
  const input = new Warehouse(b, 4, 1, 'input'),
    output = new Warehouse(b, 1, 2, 'output')
  input.stock.flour = 1
  input.stock.water = 1
  const ledger = new Ledger(changes.world, [], [input, output])
  const ticket = {}
  const r: Recipe = { ...recipes.bake, id: 'fixture', outputs: { bread: 1, flour: 1 } }
  recipes.fixture = r
  try {
    expect(ledger.convert(ticket, r, input, output)).toBe(false)
    expect(sum(input.stock)).toBe(2)
    expect(sum(output.stock)).toBe(0)
    output.capacity = 2
    expect(ledger.convert(ticket, r, input, output)).toBe(true)
    expect(output.stock).toEqual(quantities(r.outputs))
    expect(sum(input.stock)).toBe(0)
    // Even a new supply of ingredients cannot redeem the same work ticket.
    output.capacity = 4
    input.stock.water = input.stock.flour = 1
    ledger.external.water = ledger.external.flour = 1
    expect(ledger.convert(ticket, r, input, output)).toBe(false)
    ledger.verify()
    ledger.cycles.get(r.id)!.used.flour++
    expect(() => ledger.verify()).toThrow(/conservation/)
  } finally {
    delete recipes.fixture
  }
})

test('A: saplings reserve safe land, mature in ticks and restore harvestable stock after depletion', () => {
  const l = setup(['general', 'forester'])
  const c = l.s.changes,
    { world } = c
  c.setResource(cell(8, 5), { kind: 'tree', amount: 1 })
  const a = construct(l, 'nursery')
  until(l, () => l.cultivation!.trees.size > 0)
  const [id, tree] = [...l.cultivation!.trees][0]
  const p = world.tiles[id]
  expect(l.ledger.produced.log).toBe(1)
  expect(world.resources.get(id)).toMatchObject({ amount: 0, growth: 'seedling' })
  expect(l.s.finder.policy().canStand(p)).toBe(false)
  expect(l.s.traffic.free(p)).toBe(true)
  expect(l.s.jobs.spots.has(id)).toBe(false)
  expect(world.buildings.every((b) => b.entrances.every((e) => distance(p, e) > 1))).toBe(true)
  expect(distance(a.building, p)).toBeLessThanOrEqual(a.range)
  ticks(l, tree.since + config.tree.grow - l.s.tick)
  expect(world.resources.get(id)?.growth).toBe('young')
  ticks(l, config.tree.mature - config.tree.grow - 1)
  expect(l.ledger.produced.log).toBe(1)
  expect(l.ledger.regenerated.log).toBe(0)
  ticks(l)
  expect(world.resources.get(id)?.amount).toBe(config.tree.amount)
  expect(l.ledger.regenerated.log).toBe(config.tree.amount)
  until(l, () => l.ledger.produced.log > 1)
  expect(l.ledger.produced.log).toBe(l.ledger.extracted.log)
})

test('a single-file passage cannot be closed by afforestation, even if the worker can enter', () => {
  const l = setup()
  const a = construct(l, 'nursery')
  l.construction.request(a.building.id, 'range', 1)
  ticks(l)
  const c = l.s.changes
  for (const n of neighbors(c.world, a.building))
    if (!l.entrance(n) && n.row !== a.building.row && l.s.traffic.free(n)) c.setBarrier(n, true)
  ticks(l, 500)
  expect(l.cultivation!.trees.size).toBe(0)
  expect(l.cultivation!.claims.size).toBe(0)
})

test('B: fields are walkable, protected from buildings and goods, and require a farmer for harvest', () => {
  const l = setup()
  const a = construct(l, 'farm')
  const c = l.s.changes
  until(l, () => c.fields.size > 0)
  const [id, f] = [...c.fields][0]
  expect(f.stage).toBe('tilled')
  expect(l.s.jobs.policy.canStand(f)).toBe(true)
  expect(l.construction.preview('house', f).reason).toContain('農田')
  expect(c.canStore(f, 'log', 1, 1)).toBe(false)
  until(l, () => c.fields.get(id)?.stage === 'sown')
  l.population!.target('farmer', 0)
  until(l, () => c.fields.get(id)?.stage === 'growing')
  until(l, () => c.fields.get(id)?.stage === 'ripe')
  ticks(l, 200)
  expect(l.ledger.produced.grain).toBe(0)
  expect(l.stores[0].stock.sickle).toBe(1)
  l.population!.target('farmer', 1)
  until(l, () => l.ledger.produced.grain > 0)
  expect(l.ledger.balance('grain').ground).toBe(config.grain.yield)
  expect(c.fields.get(id)?.stage).toBe('stubble')
  l.construction.request(a.building.id, 'remove')
  ticks(l)
  expect(c.fields.size).toBe(0)
  expect(l.cultivation!.claims.size).toBe(0)
})

test('C/D: missing inputs, no qualified staff, pause, aquifer check and a full output stop work', () => {
  const l = setup()
  const c = l.s.changes
  for (const tile of c.world.tiles) if (distance(tile, cell(17, 8)) <= 2) c.setElevation(tile, 5.2)
  expect(l.construction.preview('well', cell(17, 8)).reason).toContain('水井')
  l.population!.target('waterman', 0)
  const well = construct(l, 'well')
  const p = l.production.plants.get(well.building.id)!
  ticks(l, 200)
  expect(l.production.status(p)).toBe('缺工')
  expect(p.site.batches).toBe(0)
  l.production.request(well.building.id, 'pause')
  l.population!.target('waterman', 1)
  ticks(l, 250)
  expect(l.production.status(p)).toBe('已暫停')
  expect(l.ledger.processed.water).toBe(0)
  l.stores[0].accepted.delete('water')
  l.production.request(well.building.id, 'pause')
  until(l, () => p.product.available === 0)
  expect(l.production.status(p)).toBe('輸出已滿')
  ticks(l, 200)
  expect(l.ledger.processed.water).toBe(p.recipe.outputCapacity)
  const bakery = construct(l, 'bakery', cell(14, 12))
  const oven = l.production.plants.get(bakery.building.id)!
  until(l, () => oven.supply.stock.water > 0)
  expect(l.production.status(oven)).toBe('缺原料')
  expect(l.ledger.processed.bread).toBe(0)
})

test.each(['house', 'villa', 'manor'] as const)(
  'E/I: %s admits only its own grant, waits for space and never removes residents',
  (kind) => {
    const l = setup(['general'], ['plank', 'stone', 'plank', 'stone'])
    const a = construct(l, kind)
    const { s, population: p } = l
    const sim = new Simulation(s.changes.world, [s])
    const door = a.building.entrances[0]
    const initial = p!.initial
    expect(p!.remaining).toBe(defs[kind].housing)
    sim.speed = 0
    sim.advance(10)
    expect(p!.added).toBe(0)
    s.changes.setBarrier(door, true)
    ticks(l, config.moveInTicks * 2)
    expect(p!.added).toBe(0)
    s.changes.setBarrier(door, false)
    until(l, () => p!.remaining === 0)
    ticks(l, config.moveInTicks * 2)
    expect(s.workers.length).toBe(initial + defs[kind].housing)
    expect(s.workers.every((w) => s.jobs.policy.canStand(w.cell))).toBe(true)
    expect(new Set(s.workers.map((w) => index(s.changes.world, w.cell))).size).toBe(s.workers.length)
    l.construction.request(a.building.id, 'remove')
    ticks(l)
    expect(l.construction.sites.size).toBe(0)
    expect(s.workers.length).toBe(initial + defs[kind].housing)
  }
)

test('F/G: require a real tool, cancel in transit, reissue and return it at an active warehouse', () => {
  const l = setup(['general', 'general'], [])
  const pop = l.population!
  pop.target('forester', 2)
  until(l, () => [...l.s.jobs.all.values()].some((j) => j.task.kind === 'transfer'))
  const j = [...l.s.jobs.all.values()].find((j) => j.task.kind === 'transfer')!
  l.s.cancel(j.id)
  expect(l.stores[0].stock.axe).toBe(1)
  until(l, () => pop.counts().forester === 1)
  ticks(l, 200)
  expect(pop.shortage('forester')).toBe(1)
  expect(l.ledger.balance('axe')).toMatchObject({ stored: 0, equipped: 1, actual: 1 })
  pop.target('forester', 0)
  until(l, () => pop.counts().forester === 0)
  expect(l.ledger.balance('axe')).toMatchObject({ stored: 1, equipped: 0, actual: 1 })
  pop.target('farmer', 1)
  ticks(l, 150)
  expect(pop.counts().farmer).toBe(0)
})

test('H: porters retain loads on cancellation and retire only after physical delivery', () => {
  const l = setup([], ['stone'])
  until(l, () => l.s.workers.some((w) => w.cargo))
  const w = l.s.workers.find((w) => w.cargo)!
  l.population!.target('porter', 0)
  l.s.order(w, null)
  ticks(l)
  expect(w.cargo?.kind).toBe('stone')
  expect(w.profession).toBe('porter')
  until(l, () => l.population!.counts().porter === 0)
  expect(w.cargo).toBeNull()
  expect(l.ledger.delivered.stone).toBeGreaterThan(0)
})

test('J: dismantling during a real batch releases the worker and restores all unconsumed inputs', () => {
  const l = setup(['general'], ['log', 'stone', 'log'])
  const a = construct(l, 'mill')
  const f = l.production.plants.get(a.building.id)!
  until(l, () => f.progress > 10)
  const log = l.ledger.balance('log').actual
  expect(f.supply.stock.log).toBeGreaterThan(0)
  l.construction.request(a.building.id, 'remove')
  ticks(l)
  expect(l.production.plants.size).toBe(0)
  expect(l.ledger.balance('log').actual).toBe(log + Math.floor(defs.mill.cost.log / 2))
  expect(l.ledger.processed.plank).toBe(0)
  until(l, () => l.stores[0].stock.saw === 1)
  expect(l.ledger.balance('saw').actual).toBe(1)
})

test('K: two mills compete for one input, only the higher priority order obtains a receipt', () => {
  const l = setup(['general', 'general'], ['stone', 'plank', 'log'])
  const a = construct(l, 'windmill')
  const b = construct(l, 'windmill', cell(14, 12))
  l.production.request(a.building.id, 'priority', -2)
  l.production.request(b.building.id, 'priority', 2)
  until(l, () => b.operators.size === 1)
  l.s.changes.setGoods(cell(6, 8), { kind: 'grain', amount: 1 })
  until(l, () => l.production.plants.get(b.building.id)!.supply.reserved === 1)
  expect(l.production.plants.get(a.building.id)!.supply.reserved).toBe(0)
  until(l, () => l.ledger.processed.flour === 1)
  ticks(l, 100)
  expect(a.batches).toBe(0)
  expect(b.batches).toBe(1)
})

test('L/N: hundred-person standby avoids background patrol, pauses and clears all economic state', () => {
  const s = new WorkerSystem(new WorldChanges(generateWorld(240618, 2)), { count: 100 })
  const l = new Logistics(s)
  const sim = new Simulation(s.changes.world, [s])
  sim.speed = 0
  sim.advance(1)
  expect(s.tick).toBe(0)
  sim.speed = 4
  for (let n = 0; n < 60; n++) sim.advance(0.05)
  expect(s.tick).toBe(240)
  expect(s.workers).toHaveLength(100)
  expect(s.workers.some((w) => w.walk > 0)).toBe(true)
  expect(s.workers.every((w) => w.trips === 0)).toBe(true)
  audit(l)
  s.destroy()
  expect(
    s.workers.length +
      s.jobs.spots.size +
      l.ports.length +
      l.shipping.active.size +
      l.population!.homes.size +
      l.production.plants.size +
      l.cultivation!.claims.size
  ).toBe(0)
})

test('B/C/G/M: from a zero-food opening to loaves, growing homes and an equipped second farmer', () => {
  const s = new WorkerSystem(new WorldChanges(generateWorld(240618, 2))),
    l = new Logistics(s)
  const step = economicOrders(l, 'village')
  const flows = new Set<string>()
  let missing = false
  for (let tick = 1; tick <= 15000; tick++) {
    s.update(s.changes.world, tick, 0.05)
    step()
    if (tick % 20 === 0) {
      audit(l)
      missing ||= l.population!.shortage('farmer') > 0
    }
    for (const t of l.shipping.active.values())
      if (t.phase === 'deliver') flows.add(t.kind + '-' + t.store.building.kind)
  }
  expect(missing).toBe(true)
  expect(l.ledger.processed.sickle).toBeGreaterThan(0)
  expect(l.population!.counts().farmer).toBe(2)
  for (const event of ['grain-windmill', 'flour-bakery', 'water-bakery', 'bread-hall', 'iron-smithy'])
    expect(flows.has(event), event).toBe(true)
  expect(l.ledger.processed.bread).toBeGreaterThan(0)
  expect(l.ledger.ingredients.water).toBe(l.ledger.processed.bread)
  expect(l.ledger.ingredients.flour).toBe(l.ledger.processed.bread)
  expect(l.ledger.ingredients.iron).toBe(l.ledger.processed.sickle)
  expect(sum(l.ledger.external)).toBe(0)
  expect(l.population!.added).toBeGreaterThanOrEqual(10)
  expect(l.cultivation!.yields.grown).toBeGreaterThan(0)
}, 60000)

test('seed 4 has no accessible stone, so its finite starting reserve is booked only once', () => {
  const l = new Logistics(new WorkerSystem(new WorldChanges(generateWorld(4, 2))))
  expect(l.ledger.initial.stone).toBe(31)
  expect(l.stores[0].stock.stone).toBe(31)
  ticks(l, 100)
  expect(l.ledger.initial.stone).toBe(31)
  expect(l.ledger.produced.stone).toBe(0)
  expect(l.ledger.balance('stone').actual).toBe(31)
})

test('a missing required tool prevents a work claim before the spot is reserved', () => {
  const l = setup()
  const w = l.s.workers[0]
  const jobs = l.s.jobs
  const job = jobs.add({ kind: 'build', buildingId: 1, cell: cell(6, 6) }, 0)
  w.state = 'SeekingJob'
  w.tool = null
  expect(jobs.claim(job, w, 0)).toBe(false)
  expect(jobs.spots.size).toBe(0)
  w.tool = 'hammer'
  expect(jobs.claim(job, w, 0)).toBe(true)
  audit(l)
})
