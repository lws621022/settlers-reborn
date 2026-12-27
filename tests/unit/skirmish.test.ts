import {describe,expect,it,vi} from 'vitest'
import {readFileSync} from 'node:fs'
import {encounter} from '../../src/simulation/skirmish/match'
import {defaults} from '../../src/simulation/skirmish/settings'
import {inspectBasin} from '../../src/simulation/skirmish/map'
import {central} from '../../src/simulation/military/capture'
import {restore} from '../../src/save/restore'
import {capture,snapshot} from '../../src/save/snapshot'
import {decode} from '../../src/save/codec'
import {digest} from '../../src/save/checksum'
import rules from '../../src/data/skirmish.json'
import military from '../../src/data/military.json'
import {index} from '../../src/world/hex'
import type {Game,SimulationState} from '../../src/save/schema'

function until(g:Game,tick:number){
  for(let i=g.crew.tick;i<tick;i++)g.simulation.advance(.05)
  expect(g.crew.tick).toBe(tick)
}
const start=()=>encounter({...defaults(),auto:true})
describe('雙城河谷與勢力邊界',()=>{
  it.each([128,256] as const)('Q · %i 格地圖雙方可達性、共同預約與獨立資產',size=>{
    for(const swap of [true,false]){
      const g=encounter({...defaults(),seed:swap?240618:711,size,swap,equal:true})
      const m=g.crew.match!,[a,b]=m.players
      expect(a.hall.col<b.hall.col).toBe(!swap)
      expect(inspectBasin(a)).toEqual(inspectBasin(b))
      expect(a.residents).toBe(b.residents)
      expect(a.logistics!.ledger.initial).toEqual(b.logistics!.ledger.initial)
      expect(m.modifier(1,'archerDamage')).toBe(0)
      expect(m.work(a,'makeBow',100)).toBe(100)
      expect(a.finder).toBe(b.finder)
      expect(a.traffic.inbound).toBe(b.traffic.inbound)
      expect(a.traffic.occupants).toBe(b.traffic.occupants)
      expect(a.traffic.free(b.workers[0].cell)).toBe(false)
      expect(a.frontier!.vision.known(b.hall)).toBe(false)
      expect(b.frontier!.vision.known(a.hall)).toBe(false)
      expect(a.military!.field).toHaveLength(0)
      expect(m.minds.map(c=>c.enabled)).toEqual([false,true])
      expect(a.logistics!.ledger).not.toBe(b.logistics!.ledger)
      expect(a.military!.post(central)).toBe(b.military!.post(central))
      g.crew.destroy()
      expect(b.workers).toHaveLength(0)
    }
  },30000)
  it('C · 禁止越權派工、跨城返家、借兵與使用對方的倉庫',()=>{
    const g=start(),[a,b]=g.crew.match!.players
    const actor=b.workers[0]
    a.order(actor,{kind:'move',cell:a.hall})
    expect(a.hasOrder(actor)).toBe(false)
    b.order(actor,{kind:'return',buildingId:a.hall.id})
    expect(b.hasOrder(actor)).toBe(false)
    expect(()=>a.military!.enlist(actor,'archer')).toThrow()
    expect(()=>b.opponent(2000000,a.hall)).toThrow()
    expect(b.admit(25,a.owner,a.workers[1].cell)).toBe(false)
    a.military!.command({type:'train',role:'archer',site:b.hall.id})
    expect(a.military!.data.orders).toHaveLength(0)
    until(g,600)
    for(const s of [a,b]){
      const l=s.logistics!
      expect(l.ports.every(p=>p.owner===s.owner)).toBe(true)
      expect([...l.shipping.active.values()].every(t=>t.worker.owner===s.owner&&t.store.owner===s.owner)).toBe(true)
      expect([...s.jobs.all.values()].every(j=>j.owner===s.owner)).toBe(true)
      expect([...s.frontier!.owned].every(k=>s.changes.world.tiles[k].owner===s.owner)).toBe(true)
    }
    g.crew.destroy()
  },15000)
  it('I · 指揮官在迷霧中無法查詢對手的居民、兵力、庫存或隱藏格上的人員',()=>{
    const g=start(),m=g.crew.match!,[a,b]=m.players
    const read=b.traffic.occupants.get.bind(b.traffic.occupants)
    const tile=vi.spyOn(b.traffic.occupants,'get').mockImplementation(k=>{
      if(!b.frontier!.vision.counts[k])throw Error('讀取迷霧位置')
      return read(k)
    })
    const enemy=vi.spyOn(a,'person').mockImplementation(()=>{throw Error('讀取敵人位置')})
    const hidden=vi.spyOn(a.logistics!.stores[0],'free').mockImplementation(()=>{throw Error('讀取敵人存貨')})
    const army=vi.spyOn(a.military!,'stats').mockImplementation(()=>{throw Error('讀取敵軍')})
    try{
      m.minds[1].think(1)
      expect(m.minds[1].state.cycles).toBe(1)
      expect(tile).toHaveBeenCalled()
      expect(army).not.toHaveBeenCalled()
      expect(hidden).not.toHaveBeenCalled()
      expect(enemy).not.toHaveBeenCalled()
    }finally{vi.restoreAllMocks();a.destroy()}
  })
  it('J、K · 低倉位時規劃倉庫，搬運目標被清空後重新派工',()=>{
    const g=start(),s=g.crew.match!.players[1],l=s.logistics!,p=l.population!
    // Restrict free space only. No goods are added and no shipment is granted.
    l.stores[0].capacity-=l.stores[0].available-120
    until(g,30)
    expect([...l.construction.sites.values()].some(a=>a.building.kind==='depot')).toBe(true)
    p.target('porter',0)
    until(g,31)
    expect(p.targets.porter).toBe(0)
    until(g,200)
    expect(p.targets.porter).toBeGreaterThan(0)
    until(g,6800)
    expect(l.stores.length).toBeGreaterThan(1)
    expect(l.ledger.processed.plank).toBeGreaterThan(0)
    expect(l.shipping.completed).toBeGreaterThan(0)
    l.shipping.audit();l.ledger.verify();p.verify()
    s.match!.players[0].destroy()
  },50000)
  it('難度只調整決策，沒有起始兵力、資產或視野加成',()=>{
    const cycles:number[]=[],initial:unknown[]=[]
    for(const level of ['easy','normal','hard'] as const){
      const g=encounter({...defaults(),levels:['normal',level]})
      const m=g.crew.match!,s=m.players[1]
      initial.push(structuredClone([s.logistics!.ledger.initial,s.residents,s.frontier!.vision.counts,
        s.military!.data.units,m.modifier(2,'swordArmour')]))
      until(g,500)
      cycles.push(m.minds[1].state.cycles)
      expect(m.minds[0].state.cycles).toBe(0)
      g.crew.destroy()
    }
    expect(initial[0]).toEqual(initial[1]);expect(initial[0]).toEqual(initial[2])
    expect(cycles[0]).toBeLessThan(cycles[1]);expect(cycles[1]).toBeLessThan(cycles[2])
  },20000)
})

describe('完整對戰與存檔',()=>{
  it('A–H、M、N · 兩方從無軍隊到交戰、補兵、據點結算，集結期續跑結果一致',async()=>{
    const g=start(),m=g.crew.match!
    expect(m.players.every(s=>!s.military!.field.length)).toBe(true)
    until(g,30300)
    for(const s of m.players){
      const l=s.logistics!,d=s.military!.data
      expect(l.construction.completed).toBeGreaterThanOrEqual(14)
      for(const n of [l.ledger.extracted.log,l.ledger.extracted.stone,l.shipping.completed,
        ...(['bread','meat','plank','iron','sword','bow'] as const).map(k=>l.ledger.processed[k]),
        d.trained.sword,d.trained.bow])expect(n).toBeGreaterThan(0)
      expect(d.units.every(u=>!u.wave&&u.owner===s.owner)).toBe(true)
      l.shipping.audit();l.ledger.verify(false);l.population!.verify(false)
    }
    const snap=snapshot(g,{slot:'manual',name:'集結'})
    expect(snap.buildings).toBe(g.simulation.world.buildings.filter(b=>b.owner===1).length)
    const resumed=restore(snap.state)
    const trained=m.players.map(s=>s.military!.data.units.length)
    until(g,36000);until(resumed,36000)
    expect(m.firstContact).toBeGreaterThan(30300)
    expect(m.outcomeTick).toBeGreaterThanOrEqual(rules.preparation+military.hold-1)
    expect([1,2]).toContain(g.crew.military!.data.winner)
    expect(m.players.some((s,i)=>{
      const a=s.military!.data
      return a.fallen.length&&a.trained.sword+a.trained.bow>trained[i]
    })).toBe(true)
    expect(await digest(capture(g))).toBe(await digest(capture(resumed)))
    g.crew.destroy();resumed.crew.destroy()
  },120000)
  it('格式 6 拒絕越權庫存、偽造營地、時鐘、出生地、工作和占位',()=>{
    const g=start()
    until(g,400)
    const base=capture(g),bad=(mutate:(data:SimulationState)=>void)=>{
      const copy=structuredClone(base)
      mutate(copy)
      expect(()=>restore(copy)).toThrow()
    }
    bad(d=>{d.skirmish!.second.logistics.ports[0].building=1})
    bad(d=>{d.skirmish!.second.military!.data.posts[0].owner=2})
    bad(d=>{d.skirmish!.second.crew.tick++})
    bad(d=>{d.skirmish!.options.swap=true})
    bad(d=>{d.skirmish!.minds[1].next=1})
    bad(d=>{Object.assign(d.skirmish!.second.crew.workers[0],{owner:1})})
    bad(d=>{d.skirmish!.second.crew.workers[0].cell=d.crew.workers[0].cell})
    bad(d=>{d.skirmish!.second.crew.jobs.jobs[0].owner=1})
    const second=g.crew.match!.players[1]
    expect(second.frontier!.vision.counts[index(g.simulation.world,g.crew.hall)]).toBe(0)
    expect(second.tick).toBe(400)
    g.crew.destroy()
  },30000)
  it('O、P · 真實格式 5 兵營存檔保留雙河邊境，沒有自動開啟電腦經濟',async()=>{
    const original=readFileSync('docs/training-v011.settlers.json','utf8')
    expect(JSON.parse(original).schemaVersion).toBe(5)
    const file=await decode(original),g=restore(file.state)
    expect(file.schemaVersion).toBe(6)
    expect(g.crew.match).toBeUndefined()
    expect(g.crew.military!.data.mode).not.toBe('peace')
    expect(g.crew.tick).toBe(file.tick)
    until(g,g.crew.tick+20)
    g.crew.destroy()
  },15000)
})
