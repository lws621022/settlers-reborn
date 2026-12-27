import { aquifer } from '../economy/recipes'
import definitions from '../../data/buildings.json'
import { offset, distance, inBounds, index, neighbors, type Cell } from '../../world/hex'
import type { Building, BuildingKind } from '../../world/model'
import type { WorkerSystem } from '../workers/system'

export type Plan = Exclude<BuildingKind, 'hall'>
export const plans = (Object.keys(definitions) as BuildingKind[]).filter((k): k is Plan => k !== 'hall')

export function blueprint(kind: Plan, center: Cell, id: number, owner = 1): Building {
  const def = definitions[kind]
  const at = (step: number[]) => offset(center, step)
  return { col: center.col, row: center.row, kind, id, owner, stage: 'foundation',
    footprint: def.footprint.map(at), entrances: def.entrances.map(at) }
}

export function placement(s: WorkerSystem, b: Building, allowPeople=false): string {
  if(b.owner!==s.owner)return '無權為其他勢力施工'
  if (!s.military && ['barracks','watchtower','frontierFort'].includes(b.kind)) return '此局未啟用軍事系統'
  const { changes, traffic, finder } = s, { world } = changes
  const def = definitions[b.kind], policy = finder.policy('carrier')
  const entries = world.buildings.filter(other=>other.owner===s.owner).flatMap(other => other.entrances)
  const blocked = new Set(b.footprint.map(p => index(world, p)))
  const heights: number[] = []
  for (const p of [...b.footprint, ...b.entrances]) {
    if (!inBounds(world, p)) return '超出地圖邊界'
    const id = index(world, p), t = world.tiles[id]
    if (!def.terrain.includes(t.terrain)) return '水域、岩地或山脈無法建造'
    if (t.owner !== b.owner && (t.owner!==null || ['expansionOutpost','barracks','watchtower','frontierFort'].includes(b.kind)||!world.atlas?.mode.outside)) return '超出我方領土'
    if (changes.buildingAt(p)) return '與建築或工地重疊'
    if (entries.some(e => !distance(e, p))) return '必須保留既有入口'
    if (world.barriers.has(id)) return '有臨時路障'
    if (changes.fields.has(id)) return '與農田重疊'
    if (world.resources.has(id)) return '請先採完樹木或石材'
    if (world.goods.has(id)) return '請等搬運工取走地面物資'
    if (t.slope > def.slope) return '坡度過陡'
    if (blocked.has(id)) {
      if (!allowPeople&&!traffic.free(p)) return '工人正在使用此格'
      heights.push(t.height)
    } else if (!policy.canStand(p)) return '搬運工無法使用入口'
  }
  if(b.kind==='expansionOutpost'&&!s.frontier)return '此局未啟用動態領土'
  const issue=s.frontier?.location(b)
  if(issue)return issue
  const special = s.logistics?.industry.placement(b,blocked)
  if(special)return special
  if (b.kind === 'well' && !aquifer(world,b)) return '水井需要濕潤低地'
  if (Math.max(...heights) - Math.min(...heights) > def.rise) return '地基高差過大'
  const level = heights.reduce((a, v) => a + v, 0) / heights.length
  for (const p of b.footprint) for (const n of neighbors(world, p)) {
    if (!blocked.has(index(world, n)) && Math.abs(world.tiles[index(world, n)].height - level) > 2)
      return '整地後周圍坡度過陡'
  }
  // Local routes are checked with the proposed footprint removed, before committing any edits.
  const doors = [...entries, ...b.entrances]
  const start = doors[0]
  if (!policy.canStand(start)) return '城鎮入口受阻'
  const goals = new Set(doors.map(e => index(world, e)))
  const seen = new Set([index(world, start)]), open = [start]
  for (const p of open) {
    goals.delete(index(world, p))
    if (!goals.size) break
    for (const n of neighbors(world, p)) {
      const id = index(world, n)
      if (!seen.has(id) && !blocked.has(id) && Number.isFinite(policy.cost(p, n))) {
        seen.add(id)
        open.push(n)
      }
    }
  }
  if (goals.size) return '入口或通道將被封閉'
  const usable = b.footprint.some(p => neighbors(world, p).some(n =>
    !blocked.has(index(world, n)) && !doors.some(d => !distance(d, n)) && s.jobs.policy.canStand(n)))
  return usable ? '' : '建築工沒有工作空間'
}
