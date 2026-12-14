import { index, neighbors } from '../../world/hex'
import type { WorkerSystem } from '../workers/system'

/** Count owned sources beside a legal loaded return route to the gate, once per opening. */
export function survey(s: WorkerSystem) {
  const { world } = s.changes
  const policy = s.finder.policy('carrier'),
    hall = world.buildings[0]
  const accessible = new Set([index(world, hall.entrances[0])])
  for (const key of accessible) {
    const t = world.tiles[key]
    for (const n of neighbors(world, t)) {
      const id = index(world, n)
      if (!accessible.has(id) && world.tiles[id].owner === hall.owner && Number.isFinite(policy.cost(n, t)))
        accessible.add(id)
    }
  }
  let timber = 0,
    stone = 0
  for (const [id, node] of world.resources) {
    if (
      world.tiles[id].owner !== hall.owner ||
      !neighbors(world, node).some((n) => accessible.has(index(world, n)))
    )
      continue
    if (node.kind === 'tree') timber += node.amount
    if (node.kind === 'stone') stone += node.amount
  }
  return { timber, stone, accessible: accessible.size }
}
