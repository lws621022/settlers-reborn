import { capture, snapshot } from '../src/save/snapshot'
import { digest, canonical } from '../src/save/checksum'
import { serialize, seal, decode } from '../src/save/codec'
import { restore } from '../src/save/restore'
import type { Game } from '../src/save/schema'
import { run, startGame } from './save-scenario'

export async function roundTrip(game: Game) {
  const file = serialize(await seal(snapshot(game, { name: '重播', slot: 'manual' })))
  game.crew.destroy()
  if (game.crew.workers.length || game.crew.routes.size) throw Error('未清除舊世界')
  return restore((await decode(file)).state)
}

// Historic hashes cover the exact V0.8 columns. Always compare the complete current state first.
export function historical(state:ReturnType<typeof capture>){
  const {frontier,military,...original}=structuredClone(state)
  if(military)throw Error("歷史存檔含軍事資料")
  if(frontier&&(frontier.fog||frontier.sources.length||frontier.plans.length||frontier.memory.length||
    frontier.initial.join()!==state.world.tiles.flatMap((t,i)=>t[5]===1?[i]:[]).join()))throw Error('歷史領土不符')
  const pop=original.logistics.population
  if(pop)for(const fields of [pop.targets,pop.shortageSampleTicks]){
    if(fields.explorer)throw Error('歷史居民資料不符')
    Reflect.deleteProperty(fields,'explorer')
  }
  for(const d of original.logistics.industry.nodes)Object.assign(d,{owner:1})
  return original
}
export async function compare(a: Game, b: Game, old=false) {
  const lhs = capture(a),
    rhs = capture(b)
  const [continuous, restored] = await Promise.all([digest(lhs), digest(rhs)])
  if (continuous !== restored) {
    const x = canonical(lhs),
      y = canonical(rhs)
    let i = 0
    while (x[i] === y[i]) i++
    throw Error('Tick ' + a.crew.tick + ' 記錄分歧 ' + x.slice(i - 90, i + 90) + ' / ' + y.slice(i - 90, i + 90))
  }
  return {
    tick: a.crew.tick,
    continuous:old?await digest(historical(lhs)):continuous,
    restored:old?await digest(historical(rhs)):restored,
    population: lhs.crew.workers.length,
    buildings: lhs.world.buildings.length,
    deliveries: lhs.logistics.shipping.completed,
    bread: lhs.logistics.ledger.processed.bread,
  }
}

export async function replay(old=false) {
  const initialTick = 5530,
    a = startGame(),
    b = startGame()
  for (const g of [a, b]) {
    run(g, initialTick)
    g.crew.logistics!.population!.target('porter', 13)
    g.crew.logistics!.construction.request(2, 'priority', 1)
    g.simulation.advance(0.013)
  }
  const resumed = await roundTrip(b)
  const checks = []
  let previous = 0
  for (const offset of [0, 1, 100, 1000, 10000]) {
    for (const g of [a, resumed]) {
      run(g, offset - previous)
      if (offset === 100) g.crew.logistics!.construction.request(2, 'range', 6)
      if (offset === 1000) g.crew.logistics!.population!.target('porter', 14)
    }
    checks.push({ offset, ...(await compare(a, resumed,old)) })
    previous = offset
  }
  a.crew.destroy()
  resumed.crew.destroy()
  return { seed: 240618, initialTick, checks }
}
