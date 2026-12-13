import type { Logistics } from '../src/simulation/logistics/system'
import type { Plan } from '../src/simulation/construction/placement'
import { distance } from '../src/world/hex'

/** All commands pass through the same placement checks and tick queue as the player. */
export function schedule(l: Logistics, kind: Plan, separation = 3) {
  const { world } = l.s.changes
  const hall = world.buildings[0]
  const possible = world.tiles.filter(t => t.owner === hall.owner &&
    world.buildings.every(b => distance(b, t) >= separation))
  possible.sort((a, b) => distance(a, hall) - distance(b, hall))
  const tile = possible.find(p => !l.construction.preview(kind, p).reason)
  if (tile) l.construction.place(kind, tile)
  return !!tile
}

export function scenario(l: Logistics, mode: string) {
  const c = l.construction
  const plans: Plan[] = mode === 'rebuild' ? ['lodge','quarry','mill','lodge','house'] :
    ['mill','depot','house','tower','depot','lodge','quarry']
  let next = 0
  let withdrawn = false
  return () => {
    const t = l.s.tick
    if (mode === 'rebuild' && !withdrawn && t >= 220 && c.sites.size) {
      c.request(c.sites.keys().next().value!, 'remove')
      withdrawn = true
    }
    if (next < plans.length && t % 40 === 1) {
      if (schedule(l, plans[next], next < 4 ? 4 : 3)) next++
      else if (schedule(l, plans[next])) next++
    }
  }
}

export function summary(l: Logistics) {
  const c = l.construction
  return { completed: c.completed, cancelled: c.cancelled, demolished: c.demolished,
    buildings: [...c.sites.values()].map(a => ({ id: a.building.id, kind: a.building.kind, state: a.state,
      work: a.work, level: a.level, jobs: a.jobs.size, stock: a.materials.stock, paid: a.paid, batches: a.batches })),
    ports: l.ports.filter(b => b.active).map(p => ({ id: p.id, port: p.port, stock: p.stock,
      booked: p.reserved, outgoing: p.withdrawals.size })),
    consumed: l.ledger.ingredients, products: l.ledger.processed, built: l.ledger.built, salvage: l.ledger.salvaged,
    plank: l.ledger.balance('plank') }
}
