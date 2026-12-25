import { test, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { startRegion } from '../../src/simulation/expedition'
import { district, scenario } from '../../scripts/frontier-scenario'
import { capture, snapshot } from '../../src/save/snapshot'
import { restore } from '../../src/save/restore'
import { seal,serialize,decode } from '../../src/save/codec'
import { digest } from '../../src/save/checksum'
import type { Game } from '../../src/save/schema'
import { distance,index,offset, type Cell } from '../../src/world/hex'
import { WorldChanges } from '../../src/world/changes'
import { generateRegion } from '../../src/world/regions'
import { defaults } from '../../src/world/atlas'
import type { BrushCell } from '../../src/world/editor'
import { completeMinerals,surveyMap } from '../../src/world/industry-map'
import { influence } from '../../src/simulation/territory/influence'
import { Visibility } from '../../src/simulation/territory/vision'
import { PlayerMap } from '../../src/view/fog'

const center={col:32,row:32}, at=(x:number,y:number)=>offset(center,[x,y])
const north=at(0,-8), east=at(6,-8), vein=at(1,-14), mine=at(0,-12)
function flat(fog=true){
  const w=generateRegion({...defaults,size:64})
  const edits=new Map<number,BrushCell>()
  for(const t of w.tiles){
    const k=index(w,t),owned=distance(center,t)<=9
    const p:BrushCell={cover:'grass',elevation:3,moisture:.6,owned,landmark:false}
    if(!distance(vein,t)){
      p.cover='rock'
      p.site={kind:'coal',capacity:120,id:k}
    }
    if(!distance(at(-5,0),t)||!distance(at(3,-12),t)||!distance(at(18,0),t))
      p.resource={id:k,kind:'tree',amount:7,col:t.col,row:t.row}
    if(!distance(at(5,0),t)||!distance(at(-3,-11),t))
      p.resource={id:k,kind:'stone',amount:5,col:t.col,row:t.row}
    edits.set(k,p)
  }
  new WorldChanges(w).editDraft(edits,[center])
  return startRegion(w,{fog,free:true,fast:true,unlimited:false,outside:false,population:20,
    supplies:{log:80,stone:80,plank:80,pickaxe:3,bread:20}})
}
function advance(g:Game,n:number,done?:()=>boolean){
  for(let i=0;i<n&&!done?.();i++)g.simulation.advance(.05)
  if(done&&!done())throw Error('未在預期步數內完成 '+g.crew.tick+' '+g.crew.logistics!.construction.message)
}
async function copy(game:Game){
  return restore((await decode(serialize(await seal(snapshot(game,{slot:'manual',name:'領界測試'}))))).state)
}
function build(g:Game,p:Cell){
  const c=g.crew.logistics!.construction
  expect(c.preview('expansionOutpost',p).reason).toBe('')
  c.place('expansionOutpost',p)
}

test('A–E、N · 視野來源重疊、探險、記憶與隱藏物資',async()=>{
  const g=flat(),s=g.crew,f=s.frontier!,v=f.vision,w=g.simulation.world
  const k=index(w,at(18,0))
  expect(f.owned.size).toBe(271)
  expect(v.visible).toBe(631)
  expect(v.counts[index(w,center)]).toBeGreaterThan(1)
  expect(v.state(k)).toBe(Visibility.Unexplored)
  expect(s.logistics!.construction.preview('house',at(18,0)).reason).toBe('需要目前視野')
  const display=new PlayerMap(v)
  expect(display.world.resources.has(k)).toBe(false)
  const e=f.exploration
  e.command({type:'target',cell:at(17,0)})
  e.command({type:'target',cell:at(20,2)})
  advance(g,2000,()=>e.completed===2)
  const worker=s.workers.find(p=>p.profession==='explorer')!
  expect(distance(worker.cell,center)).toBeGreaterThan(9)
  expect(v.state(k)).toBe(Visibility.Visible)
  expect(s.logistics!.industry.state.nodes[0].known).toBe(false)
  e.command({type:'home'})
  advance(g,2500,()=>v.state(k)===Visibility.Explored)
  expect(v.counts[index(w,center)]).toBeGreaterThan(0)
  s.changes.setResource(at(18,0),null)
  display.refresh([k])
  expect(display.world.resources.get(k)?.amount).toBe(7)
  expect(w.resources.has(k)).toBe(false)
  const old=v.explored
  e.command({type:'auto'})
  advance(g,1200,()=>v.explored>old)
  e.command({type:'stop'});advance(g,1)
  expect(e.goals.length).toBe(0)
  expect(e.auto).toBe(false)
  const loaded=await copy(g)
  expect(loaded.crew.frontier!.vision.memory.get(k)?.resource?.amount).toBe(7)
  loaded.crew.destroy();s.destroy()
},30000)

test('F、J–L、Q、S · 真實備料與完工、擴張、兩種採集、探勘採礦、拆除保護、重播',async()=>{
  const g=flat(),s=g.crew,f=s.frontier!,l=s.logistics!,c=l.construction,w=g.simulation.world
  const old=f.owned.size
  expect(c.preview('expansionOutpost',at(3,0)).reason).toContain('邊緣')
  expect(l.industry.request(mine)).toBe(false)
  build(g,north)
  advance(g,3600,()=>[...c.sites.values()].some(p=>p.state==='Building'))
  expect(f.owned.size).toBe(old)
  expect(l.ledger.built).toMatchObject({log:4,plank:4,stone:6})
  expect(l.shipping.completed).toBeGreaterThanOrEqual(14)
  advance(g,1500,()=>f.owned.size>old)
  expect(c.completed).toBe(1)
  const src=[...f.sources.values()][0]
  expect(src.reach).toBeLessThan(8)
  f.exploration.command({type:'target',cell:at(-20,4)})
  const other=await copy(g)
  advance(other,180);advance(g,180)
  expect(await digest(capture(other))).toBe(await digest(capture(g)))
  other.crew.destroy()
  expect(w.tiles[index(w,vein)].owner).toBe(1)
  expect(l.industry.state.nodes[0]).toMatchObject({owner:null,known:false,extracted:0})
  expect(l.industry.request(mine)).toBe(true)
  advance(g,2500,()=>l.industry.state.nodes[0].known)
  expect(c.preview('coalMine',mine).reason).toBe('')
  c.place('coalMine',mine)
  advance(g,600,()=>!!s.changes.buildingAt(mine))
  c.request(src.id,'remove')
  advance(g,1)
  expect(c.message).toContain('失去領土')
  expect(f.sources.size).toBe(1)
  l.population!.target('geologist',0)
  l.population!.target('miner',1)
  advance(g,7000)
  expect(l.ledger.processed.coal).toBeGreaterThanOrEqual(4)
  expect(w.resources.has(index(w,at(3,-12)))).toBe(false)
  expect(w.resources.has(index(w,at(-3,-11)))).toBe(false)
  expect(l.industry.state.nodes[0].extracted).toBe(l.ledger.processed.coal)
  const bad=capture(g);bad.frontier!.sources[0].cells.pop()
  expect(()=>restore(bad)).toThrow()
  const altered=capture(g);altered.frontier!.visible++
  expect(()=>restore(altered)).toThrow()
  l.ledger.verify();l.industry.audit();s.destroy()
},40000)

test('G · 隔水島與其他玩家土地不在影響內',()=>{
  const g=flat(false),w=g.simulation.world
  for(const t of w.tiles)if(t.row===19)g.crew.changes.setElevation(t,-1)
  g.crew.changes.setOwner(at(2,-10),2)
  const ids=influence(w,{...w.buildings[0],...north},8)
  expect(ids.some(id=>w.tiles[id].row<=19||w.tiles[id].owner===2)).toBe(false)
  expect(ids).toContain(index(w,at(1,-11)))
  g.crew.destroy()
})
test('H、I · 兩處拓荒貢獻重疊，拆除後只撤回無來源的區域',()=>{
  const g=flat(),s=g.crew,f=s.frontier!,l=s.logistics!,c=l.construction
  build(g,north);build(g,east)
  advance(g,5500,()=>f.sources.size===2&&[...f.sources.values()].every(b=>b.reach===8))
  const [a,b]=[...f.sources.values()]
  const overlap=a.cells.filter(id=>b.cells.includes(id)&&!f.initial.has(id))
  expect(overlap.length).toBeGreaterThan(0)
  expect(f.owned.size).toBe(new Set([...f.initial,...a.cells,...b.cells]).size)
  advance(g,3000,()=>!f.removal(a.id))
  c.request(a.id,'remove');advance(g,1)
  expect(f.owned).toEqual(new Set([...f.initial,...b.cells]))
  expect(f.sources.size).toBe(1)
  expect(overlap.every(i=>f.owned.has(i))).toBe(true)
  l.ledger.verify();s.destroy()
},24000)
test('O · 大聚落可在工人離開後動工，清場前不設地基，讀檔保留預約',async()=>{
  const game=district(256,1000,false),s=game.crew,l=s.logistics!,f=s.frontier!
  const {sample,summary}=scenario(game,true)
  s.onSample=sample
  advance(game,321)
  expect((summary().placement['可放置']??0)+ (summary().placement['可預約清場']??0)).toBeGreaterThan(0)
  s.onSample=undefined
  const b=s.workers.find(w=>!w.jobId&&!w.cargo&&w.profession==='general'&&!l.construction.preview('house',w.cell).reason)!
  const p={...b.cell}
  expect(l.construction.preview('house',p).waiting).toBe(true)
  l.construction.place('house',p);advance(game,1)
  expect(f.clearance.plans.some(x=>!distance(p,x.center))).toBe(true)
  expect(s.changes.buildingAt(p)).toBeUndefined()
  expect(distance(b.cell,p)).toBe(0)
  const loaded=await copy(game)
  const plans=loaded.crew.frontier!.clearance
  expect(plans.held.has(index(s.changes.world,p))).toBe(true)
  plans.cancel(p)
  advance(loaded,1)
  expect(plans.held.has(index(s.changes.world,p))).toBe(false)
  expect(loaded.crew.changes.buildingAt(p)).toBeUndefined()
  advance(game,1200,()=>!!s.changes.buildingAt(p))
  expect(s.changes.buildingAt(p)).toBeDefined()
  expect(distance(b.cell,p)).toBeGreaterThan(0)
  expect(s.workers.length).toBe(1000)
  expect(new Set(s.workers.map(w=>index(s.changes.world,w.cell))).size).toBe(1000)
  loaded.crew.destroy();s.destroy()
},30000)
for(const [i,file] of ['demo','industry','atlas-v09'].entries())test('P · 正式格式 '+(i+1)+' 逐版升級',async()=>{
  const text=await readFile('docs/'+file+'.settlers.json','utf8'), raw=JSON.parse(text)
  const data=await decode(text)
  expect(raw.schemaVersion).toBe(i+1)
  expect(data.schemaVersion).toBe(4)
  expect(data.state.world.tiles).toEqual(raw.state.world.tiles)
  expect(data.state.crew.workers).toEqual(raw.state.crew.workers)
  const g=restore(data.state),f=g.crew.frontier!
  expect(f.vision.visible).toBe(raw.state.world.tiles.length)
  expect(f.owned).toEqual(f.initial)
  advance(g,120)
  g.crew.logistics!.ledger.verify()
  g.crew.destroy()
},16000)
test('R、U · 自訂四地貌的三礦選項與原始琥珀泉分離',async()=>{
  for(const type of ['valley','desert','islands','alpine'] as const){
    const d=completeMinerals(generateRegion({...defaults,size:64,type}))
    expect(surveyMap(d).missing).toEqual([])
    const g=startRegion(d,{fog:true,free:false,fast:false,unlimited:false,outside:false,population:20,supplies:{}})
    advance(g,100);expect(d.buildings.length).toBe(0);g.crew.destroy()
  }
  const desert=JSON.parse(await readFile('public/maps/desert.settlersmap.json','utf8'))
  expect(desert.sites.every((x:{kind:string})=>x.kind==='fish')).toBe(true)
})
