import { describe, expect, it } from 'vitest'
import { distance, index, neighbors, neighbor } from '../../src/world/hex'
import { generateWorld } from '../../src/world/generate'
import { Simulation } from '../../src/simulation/systems'

describe('odd-r hex map', () => {
  it('preserves opposite edges across both row parities', () => {
    for (const row of [4, 5]) {
      const p = { col: 10, row }
      for (let i = 0; i < 6; i++) {
        const n = neighbor(p, i)
        expect(distance(n, p)).toBe(1)
        expect(neighbor(n, (i + 3) % 6)).toEqual(p)
      }
    }
    expect(neighbors({ width: 128, height: 128 }, { row: 0, col: 0 })).toHaveLength(2)
  })
  it('reproduces all fields and resources without sharing state', () => {
    const a = generateWorld(42), b = generateWorld(42)
    expect(JSON.stringify(a.tiles) === JSON.stringify(b.tiles)).toBe(true)
    expect([...a.resources]).toEqual([...b.resources])
    expect(a.buildings).toEqual(b.buildings)
    expect(generateWorld(41).tiles[4085].elevation).not.toBe(a.tiles[4085].elevation)
    expect(() => generateWorld(-1)).toThrow()
    expect(() => generateWorld(2 ** 32)).toThrow()
  })
  it.each([0, 1, 240618, 0xffffffff, 75321])('has usable land, relief and resources for %i', seed => {
    const w = generateWorld(seed)
    expect(w.tiles).toHaveLength(128 ** 2)
    expect(new Set(w.tiles.map(t => t.terrain)).size).toBe(6)
    expect(new Set([...w.resources.values()].map(r => r.kind)).size).toBe(3)
    const h = w.buildings[0]
    expect(h.footprint).toHaveLength(7)
    for (const p of h.footprint) {
      expect(w.tiles[index(w, p)]).toMatchObject({ owner: 1, terrain: 'grass', slope: 0 })
      expect(w.resources.has(index(w, p))).toBe(false)
    }
    expect(w.tiles.every(t => t.slope >= 0 && t.slope < 90 && t.height >= 0)).toBe(true)
    expect(w.tiles.some(t => t.slope > 10)).toBe(true)
    expect(w.tiles.every(t => t.terrain !== 'water' || (!t.owner && !w.resources.has(index(w, t))))).toBe(true)
    const reachable = new Set([index(w, h)])
    for (const i of reachable) {
      for (const p of neighbors(w, w.tiles[i])) {
        if (w.tiles[index(w, p)].owner === 1) reachable.add(index(w, p))
      }
    }
    expect(reachable.size).toEqual(w.tiles.filter(t => t.owner === 1).length)
    for (const r of w.resources.values()) {
      if (r.amount <= 0 || r.id !== index(w, r)) throw new Error('Invalid resource at ' + r.id)
    }
  })
  it('updates each registered system in fixed increments', () => {
    const ticks: number[] = []
    const sim = new Simulation(generateWorld(5), [{ name: 'workers', update: (_, t, dt) => {
      expect(dt).toBe(0.05)
      ticks.push(t)
    } }])
    sim.advance(0.033)
    sim.advance(0.077)
    expect(ticks).toEqual([1, 2])
    sim.advance(60)
    expect(ticks).toHaveLength(7)
  })
})
