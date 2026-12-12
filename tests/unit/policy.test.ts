import { expect, it } from 'vitest'
import { MovementPolicy } from '../../src/navigation/policy'
import { neighbor, neighbors } from '../../src/world/hex'
import { tileAt } from '../../src/world/model'
import { generateWorld } from '../../src/world/generate'
import { WorldChanges, type Change } from '../../src/world/changes'
import { building, cell, plain } from './fixture'

it('allows all six directions on both row parities but never wraps or jumps', () => {
  const policy = new MovementPolicy(plain())
  for (const row of [2, 3]) {
    const a = cell(4, row)
    for (let d = 0; d < 6; d++) expect(policy.cost(a, neighbor(a, d))).toBe(10)
    expect(policy.cost(a, cell(6, row))).toBe(Infinity)
  }
  for (const p of [cell(-1, 3), cell(9, 2), cell(4, 7), cell(2.1, 2)]) {
    expect(policy.canStand(p)).toBe(false)
  }
})

it('allows bare forest and sand, excludes mountains, water and occupied resources', () => {
  const changes = plain(), p = cell(4, 3)
  const policy = new MovementPolicy(changes)
  const t = tileAt(changes.world, p)!
  for (const terrain of ['forest', 'sand', 'rock', 'water', 'mountain'] as const) {
    t.terrain = terrain
    expect(policy.canStand(p)).toBe(!['water', 'mountain'].includes(terrain))
  }
  t.terrain = 'grass'
  for (const kind of ['tree', 'stone', 'ore'] as const) {
    changes.setResource(p, { kind, amount: 2 })
    expect(policy.goals(p)).toEqual([])
    expect(policy.goals({ resource: p })).toEqual(neighbors(changes.world, p))
    changes.setResource(p, null)
    expect(policy.goals({ resource: p })).toEqual([])
  }
})

it('updates slopes locally and distinguishes maximum grade from step and uphill cost', () => {
  const changes = plain(), a = cell(4, 3), b = cell(5, 3)
  const walk = new MovementPolicy(changes), carry = new MovementPolicy(changes, 'carrier')
  changes.setElevation(a, 4.6)
  expect(walk.cost(a, b)).toBe(13)
  expect(walk.cost(b, a)).toBe(20)
  expect(carry.canStand(a)).toBe(true)
  expect(carry.cost(a, b)).toBe(Infinity)
  changes.setElevation(a, 6.4)
  expect(walk.canStand(b)).toBe(false)
  expect(walk.canStand(cell(6, 3))).toBe(true)
  changes.setElevation(a, 3)
  expect(walk.cost(b, a)).toBe(10)
})

it('keeps footprints and entrances separate, rejecting invalid changes atomically', () => {
  const changes = plain(), policy = new MovementPolicy(changes)
  changes.addBuilding(building)
  expect(building.footprint.every(p => !policy.canStand(p))).toBe(true)
  expect(policy.goals({ buildingId: 2 })).toEqual(building.entrances)
  expect(() => changes.addBuilding({ ...building, id: 3 })).toThrow()
  expect(() => changes.setBarrier(building, true)).toThrow()
  expect(changes.revision).toBe(1)
  changes.setBarrier(building.entrances[0], true)
  expect(policy.goals({ buildingId: 2 })).toEqual([])
  changes.removeBuilding(2)
  expect(policy.canStand(building)).toBe(true)
  expect(policy.goals({ buildingId: 2 })).toEqual([])
})

it('publishes bounded change sets, batches barrier clearing and supports unsubscribe', () => {
  const changes = plain(), history: Change[] = [], a = cell(1, 1)
  const unsubscribe = changes.subscribe(change => history.push(change))
  changes.setGoods(a, { kind: 'stone', amount: 3 })
  expect(new MovementPolicy(changes).canStand(a)).toBe(true)
  changes.setGoods(a, null)
  changes.setOwner(a, 1)
  changes.setElevation(a, 0)
  expect(tileAt(changes.world, a)).toMatchObject({ owner: null, terrain: 'water', height: 0 })
  changes.setBarrier(cell(4, 4), true)
  changes.setBarrier(cell(5, 4), true)
  changes.clearBarriers()
  unsubscribe()
  changes.setElevation(a, 3)
  expect(history.map(h => h.ids.length)).toEqual([1, 1, 1, 7, 1, 1, 2])
  expect(history.at(-1)?.revision).toBe(7)
})

it('preserves the default start and provides a free approach to the original hall', () => {
  const changes = new WorldChanges(generateWorld(240618))
  const hall = changes.world.buildings[0]
  expect(hall).toMatchObject({ col: 68, row: 56 })
  expect(new MovementPolicy(changes).goals({ buildingId: hall.id })).toEqual([cell(68, 58)])
})
