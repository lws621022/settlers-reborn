import { militaryFormat, frontierFormat, atlasFormat, legacySchema, previousSchema } from './format'
import { defaultPolicy } from '../simulation/logistics/allocation'
import { initialIndustry } from '../simulation/economy/industry'
import { deposits } from '../simulation/economy/deposits'
import { quantities, materials } from '../simulation/logistics/inventory'
import { roles } from '../simulation/economy/recipes'
import rules from '../data/logistics.json'
import { gameVersion, schemaVersion, type Draft } from './schema'

export type Versioned = { schemaVersion: number }
export type Migration = (source: Versioned) => Versioned
/** Historical registry and shape are checked before any columns can be backfilled. */
function upgradeV1(source: Versioned): Draft {
  const header = legacySchema.headerSchema.parse(source)
  const data = legacySchema.stateSchema.parse(header.state) as unknown as Draft['state']
  const { world: w, logistics: l } = data
  for (const p of l.ports) {
    p.stock = quantities(p.stock)
    p.limit = quantities(p.limit)
    for (const m of materials) if (!(m in l.shipping.priorities)) p.accepted.push(m)
  }
  for (const s of l.construction.sites) {
    s.cost = quantities(s.cost)
    s.paid = quantities(s.paid)
  }
  for (const [k, stock] of Object.entries(l.ledger))
    if (k !== 'cycles' && !Array.isArray(stock)) Object.assign(stock, quantities(stock))
  for (const [, line] of l.ledger.cycles) {
    line.used = quantities(line.used)
    line.made = quantities(line.made)
  }
  for (const m of materials) l.shipping.priorities[m] ??= rules.materials[m].priority
  if (l.population)
    for (const r of roles) {
      if(r==='explorer')continue
      l.population.targets[r] ??= 0
      l.population.shortageSampleTicks[r] ??= 0
    }
  l.shipping.allocation = defaultPolicy(false)
  l.industry = initialIndustry(deposits(w, (i) => w.tiles[i][0], data.clock.tick))
  // The v2 schema used a fixed placeholder for the natural node's access.
  for(const d of l.industry.nodes)Object.assign(d,{owner:1})
  return { ...header, state: data, gameVersion, schemaVersion: 2 }
}
function upgradeV2(source: Versioned): Draft {
  const header = previousSchema.headerSchema.parse(source)
  const state = previousSchema.stateSchema.parse(header.state) as unknown as Draft['state']
  return { ...header, state, gameVersion, schemaVersion: 3 }
}
function upgradeV3(source:Versioned):Draft{
  const schema=atlasFormat((source as Draft).state?.world?.width)
  const header=schema.headerSchema.parse(source)
  const state=schema.stateSchema.parse(header.state) as unknown as Draft['state']
  const {world,logistics:l}=state
  if(l.population){l.population.targets.explorer=0;l.population.shortageSampleTicks.explorer=0}
  for(const d of l.industry.nodes)d.owner=null
  state.frontier={initial:world.tiles.flatMap((t,i)=>t[5]===1?[i]:[]),fog:false,visible:world.tiles.length,
    sources:[],plans:[],memory:[],exploration:{goals:[],orders:[],auto:false,next:0,completed:0,failed:0}}
  return {...header,state,gameVersion,schemaVersion:4}
}
function upgradeV4(source:Versioned):Draft{
  const schema=frontierFormat((source as Draft).state?.world?.width)
  const header=schema.headerSchema.parse(source)
  const state=schema.stateSchema.parse(header.state) as unknown as Draft['state']
  state.military=null
  return {...header,state,gameVersion,schemaVersion:5}
}
function upgradeV5(source:Versioned):Draft{
  const schema=militaryFormat((source as Draft).state?.world?.width)
  const header=schema.headerSchema.parse(source)
  const state=schema.stateSchema.parse(header.state) as unknown as Draft['state']
  return {...header,state,gameVersion,schemaVersion:6}
}
export const migrations: ReadonlyMap<number, Migration> = new Map([[1, upgradeV1], [2, upgradeV2],[3,upgradeV3],[4,upgradeV4],[5,upgradeV5]])

/** Inputs have already passed the checksum check. Never upgrade a slot in place. */
export function migrate<T>(
  original: Versioned,
  validate: (value: unknown) => T,
  steps = migrations,
  target = schemaVersion
): T {
  if (!Number.isSafeInteger(original.schemaVersion) || original.schemaVersion < 1)
    throw Error('未知的存檔格式')
  if (original.schemaVersion > target) throw Error('此存檔來自較新的版本，請更新遊戲')
  let data = original.schemaVersion === target ? original : structuredClone(original)
  while (data.schemaVersion < target) {
    const v = data.schemaVersion
    const step = steps.get(v)
    if (!step) throw Error('不支援此舊版存檔')
    data = step(data)
    if (data.schemaVersion !== v + 1) throw Error('存檔版本遷移失敗')
  }
  return validate(data)
}
