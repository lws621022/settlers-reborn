import { defaults } from '../../src/world/atlas'
import { generateRegion } from '../../src/world/regions'
import { MapEditor } from '../../src/world/editor'
import { expect, it } from 'vitest'
import { random } from '../../src/core/random'
import { Pathfinder, PathQueue } from '../../src/navigation/pathfinder'
import { MovementPolicy, type Profile } from '../../src/navigation/policy'
import { index, neighbor, neighbors, type Cell } from '../../src/world/hex'
import { building, cell, plain } from './fixture'

// Independent O(V²) reference implementation. No heap, heuristic or cached edges.
function dijkstra(policy: MovementPolicy, start: Cell, goal: Cell) {
  const w = policy.changes.world
  if (!policy.canStand(start) || !policy.canStand(goal)) return Infinity
  const dist = new Float64Array(w.tiles.length).fill(Infinity)
  const done = new Set<number>()
  dist[index(w, start)] = 0
  while (true) {
    let current = -1
    for (let i = 0; i < dist.length; i++) {
      if (!done.has(i) && dist[i] < (current < 0 ? Infinity : dist[current])) current = i
    }
    if (current < 0) return Infinity
    if (current === index(w, goal)) return dist[current]
    done.add(current)
    const p = w.tiles[current]
    for (const n of neighbors(w, p)) {
      const j = index(w, n)
      dist[j] = Math.min(dist[j], dist[current] + policy.cost(p, n))
    }
  }
}

it('handles six adjacent goals, zero length, bounds and blocked endpoints', () => {
  const changes = plain(), finder = new Pathfinder(changes), start = cell(3, 3)
  expect(finder.find({ start, target: start }).path).toEqual({ cells: [start], cost: 0 })
  for (let dir = 0; dir < 6; dir++) {
    const target = neighbor(start, dir)
    expect(finder.find({ start, target }).path).toEqual({ cells: [start, target], cost: 10 })
  }
  expect(finder.find({ start: cell(-1, 1), target: start }).status).toBe('blocked-start')
  expect(finder.find({ start, target: cell(9, 2) }).status).toBe('blocked-goal')
  changes.setBarrier(start, true)
  expect(finder.find({ start, target: start }).status).toBe('blocked-start')
})

it('replans on path blockage, finds a newly opened shortcut outside the detour, retains remote hits', () => {
  const changes = plain(), finder = new Pathfinder(changes)
  const request = { start: cell(1, 2), target: cell(7, 2) }, mid = cell(4, 2)
  const direct = finder.find(request)
  expect(direct.path?.cost).toBe(60)
  expect(finder.find(request)).toMatchObject({ hit: true, expanded: 0 })
  changes.setBarrier(cell(8, 6), true)
  expect(finder.find(request).hit).toBe(true)
  changes.setBarrier(mid, true)
  const detour = finder.find(request)
  expect(detour.hit).toBe(false)
  expect(detour.path?.cost).toBeGreaterThan(60)
  expect(detour.path?.cells).not.toContainEqual(mid)
  changes.setBarrier(mid, false)
  expect(finder.find(request)).toMatchObject({ hit: false, path: direct.path })
  changes.setOwner(mid, 1)
  changes.setGoods(mid, { kind: 'stone', amount: 2 })
  expect(finder.find(request).hit).toBe(true)
})

it('invalidates negative results, resource approaches, entrances and edge costs', () => {
  const changes = plain(), finder = new Pathfinder(changes)
  const request = { start: cell(0, 3), target: cell(8, 3) }
  for (let row = 0; row < 7; row++) changes.setBarrier(cell(4, row), true)
  expect(finder.find(request).status).toBe('unreachable')
  expect(finder.find(request)).toMatchObject({ hit: true, path: null })
  changes.setBarrier(cell(4, 3), false)
  expect(finder.find(request).path?.cost).toBe(80)
  changes.clearBarriers()
  changes.addBuilding(building)
  expect(finder.find(request).path?.cells).not.toContainEqual(cell(5, 3))
  expect(finder.find({ ...request, target: { buildingId: 2 } }).path?.cells.at(-1)).toEqual(cell(4, 4))
  changes.removeBuilding(2)
  expect(finder.find(request).path?.cost).toBe(80)
  const resource = cell(4, 3)
  changes.setResource(resource, { kind: 'tree', amount: 1 })
  expect(finder.find(request).path?.cost).toBeGreaterThan(80)
  const work = { ...request, target: { resource } }
  expect(finder.find(work).path?.cells.at(-1)).toEqual(cell(3, 3))
  changes.setResource(resource, null)
  expect(finder.find(work).status).toBe('blocked-goal')
  expect(finder.find(request).path?.cost).toBe(80)
  changes.setElevation(resource, 4)
  expect(finder.find(request).path?.cost).toBe(88)
  changes.setElevation(resource, 3)
  expect(finder.find(request).path?.cost).toBe(80)
})

it('uses bounded LRU, deterministic tie breaks, profile isolation and FIFO budgets', () => {
  const changes = plain(), finder = new Pathfinder(changes, 2)
  const a = { start: cell(0, 0), target: cell(8, 6) }
  const b = { ...a, target: cell(2, 1) }
  const initial = finder.find(a)
  expect(finder.find(b).hit).toBe(false)
  expect(finder.find(a).hit).toBe(true)
  expect(finder.find({ ...a, profile: 'carrier' }).hit).toBe(false)
  expect(finder.find(b).hit).toBe(false)
  expect(finder.find(a).path).toEqual(initial.path)
  const queue = new PathQueue(finder)
  const first = queue.enqueue(a), second = queue.enqueue(b)
  queue.cancel(queue.enqueue(a))
  changes.setBarrier(a.target, true)
  expect(queue.process(1).get(first)?.status).toBe('blocked-goal')
  expect(queue.size).toBe(1)
  expect(queue.process(1).get(second)?.revision).toBe(changes.revision)
  expect(queue.size).toBe(0)
})

it.each<Profile>(['walker', 'carrier'])('agrees with Dijkstra on weighted maps before and after edits (%s)', profile => {
  let reachable = 0
  for (let seed = 1; seed <= 10; seed++) {
    const changes = plain(), world = changes.world
    for (const t of world.tiles) {
      const r = random(seed, t.col, t.row)
      t.moisture = r < 0.35 ? 0.8 : 0.4
      changes.setElevation(t, r < 0.13 ? 0 : r < 0.27 ? 0.7 : 1 + r * 1.7)
    }
    const finder = new Pathfinder(changes), policy = new MovementPolicy(changes, profile)
    const free = world.tiles.filter(t => policy.canStand(t))
    for (let i = 0; i < 12; i++) {
      const start = free[i % free.length], target = free[(free.length - i - 1) % free.length]
      const obstacle = free[(i + 4) % free.length]
      for (const enabled of [false, true, false]) {
        changes.setBarrier(obstacle, enabled)
        const { path } = finder.find({ start, target, profile })
        expect(path?.cost ?? Infinity).toBe(dijkstra(policy, start, target))
        if (!path) continue
        reachable++
        const sum = path.cells.slice(1).reduce((c, p, j) => c + policy.cost(path.cells[j], p), 0)
        expect(sum).toBe(path.cost)
      }
    }
  }
  expect(reachable).toBeGreaterThan(40)
})

it.each<Profile>(['walker','carrier'])('新版地圖按需計算邊成本，修改雙向與開放捷徑後符合 Dijkstra (%s)', profile => {
  const draft=generateRegion({...defaults,size:64})
  const e=new MapEditor(draft)
  const pf=new Pathfinder(e.changes)
  const policy=pf.policy(profile)
  const a=cell(29,32), b=cell(35,32), mid=cell(32,32)
  const check=()=>{
    for(const [start,target] of [[a,b],[b,a]]){
      expect(pf.find({start,target,profile}).path?.cost).toBe(dijkstra(policy,start,target))
      expect(pf.find({start,target,profile}).hit).toBe(true)
    }
  }
  check()
  const brush={radius:0,amount:1,player:1,tool:'terrain',surface:'sand'} as const
  e.paint(mid,brush);e.finish();check()
  e.paint(mid,{...brush,tool:'water',surface:'river'});e.finish();check()
  e.undo();check()
  e.paint(mid,{...brush,surface:'grass'});e.finish();check()
  e.changes.setBarrier(mid,true);check()
  e.changes.setBarrier(mid,false);check()
  pf.destroy()
})
