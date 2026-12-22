import cfg from '../../data/atlas.json'
import { materials } from './inventory'
import type { Logistics } from './system'

/** Sandbox grants have their own source column. No stock teleports to a site. */
export function refill(l: Logistics) {
  const {
    tick,
    changes: { world },
  } = l.s
  const chart = world.atlas
  if (!chart?.mode.unlimited || tick % cfg.refillInterval) return
  const hall = l.stores.find((p) => p.active && p.building.kind === 'hall')
  if (!hall) return
  let dirty = false
  for (const k of materials) if (hall.grant(k, cfg.refill, world)) dirty = true
  if (dirty) l.ledger.verify()
}
