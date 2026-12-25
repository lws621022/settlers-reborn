import type { Building } from '../../world/model'
import { distance, index, neighbors } from '../../world/hex'
import type { Logistics } from '../logistics/system'
import { materials, quantities, type Stock } from '../logistics/inventory'
import rules from '../../data/logistics.json'

/** Plan the full return before releasing any claims. Failure leaves the building fully operational. */
export function recover(l: Logistics, building: Building, spent: Stock, release: () => void) {
  const { s, ports, shipping, ledger } = l
  const { changes } = s, { world } = changes
  const owned = ports.filter(p => p.building === building)
  const recovered = quantities()
  const free = new Set<number>()
  const after=building.kind==='expansionOutpost'?s.frontier?.union(building.id):undefined
  const queue = [...building.entrances]
  const seen = new Set(queue.map(p => index(world, p)))
  const policy = s.finder.policy('carrier')
  for (const p of queue) {
    if (!policy.canStand(p)) continue
    if ((!after||after.has(index(world,p)))&&!s.frontier?.clearance.held.has(index(world,p))&&!l.entrance(p) && world.tiles[index(world, p)].owner === building.owner) free.add(index(world, p))
    for (const n of neighbors(world, p)) {
      const id = index(world, n)
      if (seen.has(id) || distance(n, building) > rules.salvageRadius || !Number.isFinite(policy.cost(p, n))) continue
      seen.add(id)
      queue.push(n)
    }
  }
  const drops: Parameters<typeof changes.refund>[0] = []
  for (const kind of materials) {
    recovered[kind] = Math.floor(spent[kind] * rules.salvagePercent / 100)
    let remaining = recovered[kind] + owned.reduce((a, p) => a + p.stock[kind], 0)
    for (const id of free) {
      if (!remaining) break
      const pile = world.goods.get(id)
      const amount = Math.min(remaining, pile ? pile.capacity - pile.amount : rules.pileLimit)
      const cell = world.tiles[id]
      if (!changes.canStore(cell, kind, building.owner, amount)) continue
      drops.push({ cell, kind, amount })
      free.delete(id)
      remaining -= amount
    }
    if (remaining) return false
  }
  for (const p of owned) shipping.unlink(p)
  release()
  return changes.refund(drops, building.owner, () => {
    for (const k of materials) {
      for (const p of owned) p.stock[k] = 0
      ledger.salvaged[k] += recovered[k]
    }
    ledger.verify()
  })
}
