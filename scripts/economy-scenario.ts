import type { Logistics } from '../src/simulation/logistics/system'
import type { Plan } from '../src/simulation/construction/placement'
import { schedule, scenario } from './construction-scenario'

export function economicOrders(l: Logistics, mode: string) {
  if (mode === 'crowd') return scenario(l, 'district')
  const pop = l.population!,
    c = l.construction
  const queue: Plan[] = [
    'mill',
    'nursery',
    'villa',
    'farm',
    'well',
    'windmill',
    'bakery',
    'smithy',
    'depot',
    'farm',
    'windmill',
    'bakery',
    'house',
  ]
  let requested: Plan | undefined
  let adjusted = false,
    selected = 0,
    expanded = false
  return () => {
    const tick = l.s.tick
    if (tick % 40 !== 1) return
    const sites = [...c.sites.values()]
    if (!expanded && c.completed >= 13) {
      expanded = true
      queue.push('depot', 'depot', 'depot')
    }
    if (requested && sites.at(-1)?.building.kind === requested) {
      queue.shift()
      requested = undefined
    }
    if (queue.length && sites.filter((a) => a.state !== 'Completed').length < 3) {
      const k = queue[0]
      if (schedule(l, k, 4) || schedule(l, k, 3) || schedule(l, k, 2)) requested = k
    }
    if (pop.added >= 4 && !adjusted) {
      pop.target('farmer', 2)
      pop.target('quarrier', 1)
      pop.target('forester', 1)
      pop.target('porter', 14)
      adjusted = true
    }
    for (const [id, p] of l.production.plants) {
      if (p.site.building.kind === 'smithy' && !selected) {
        selected = id
        l.production.request(id, 'recipe', 'sickle')
        l.production.request(id, 'priority', 2)
      }
      if (id === selected && p.site.batches >= 2 && !p.paused) l.production.request(id, 'pause')
    }
  }
}

export function economySummary(l: Logistics) {
  const p = l.population!,
    c = l.cultivation!,
    { ledger } = l
  return {
    initial: p.initial,
    added: p.added,
    removed: p.removed,
    total: l.s.workers.length,
    roles: p.counts(),
    targets: p.targets,
    remaining: p.remaining,
    shortageSampleTicks: p.shortageSampleTicks.farmer,
    populationChecks: p.checks,
    populationErrors: p.errors,
    crops: c.yields,
    regenerated: ledger.regenerated,
    fields: l.s.changes.fields.size,
    receipts: Object.fromEntries(ledger.cycles),
    deliveriesPerMaterial: ledger.delivered,
    plants: [...l.production.plants.values()].map((f) => ({
      id: f.site.building.id,
      recipe: f.recipe.id,
      batches: f.site.batches,
      operators: [...f.site.operators],
      status: l.production.status(f),
      existed: l.s.tick - f.started,
      worked: f.activeTicks,
      utilization: f.activeTicks / Math.max(1, l.s.tick - f.started),
      missingInputs: f.missingInputs,
      missingStaff: f.missingStaff,
      full: f.blocked,
      progress: f.progress,
    })),
    residents: l.s.workers.map((w) => [
      w.id,
      w.profession,
      w.cell.col,
      w.cell.row,
      w.tool,
      w.cargo?.kind ?? null,
      w.state,
      w.jobId ?? null,
    ]),
    balances: Object.fromEntries(
      Object.keys(ledger.initial).map((k) => [k, ledger.balance(k as keyof typeof ledger.initial)])
    ),
  }
}
