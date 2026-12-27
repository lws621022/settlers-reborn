import {residentOffset} from '../simulation/skirmish/identity'
import rules from '../data/skirmish.json'
import {nation} from '../simulation/skirmish/settings'
import {homeland} from '../simulation/military/factions'
import {quota} from '../simulation/military/recruitment'
import defs from '../data/buildings.json'
import cfg from '../data/military.json'
import type {WorkerSystem} from '../simulation/workers/system'
import {weapon} from '../simulation/military/model'
import {central,redoubt} from '../simulation/military/capture'
import {index,distance,inBounds} from '../world/hex'
import {materials} from '../simulation/logistics/inventory'

function requireArmy(ok:unknown,subject:string): asserts ok{
  if(!ok)throw Error('軍事存檔資料異常 · '+subject)
}
function unique(ids:number[]){requireArmy(new Set(ids).size===ids.length,'重複預約或身分')}
export function auditArmy(s:WorkerSystem){
  const m=s.military,l=s.logistics!,pop=l.population,world=s.changes.world
  const barracks=world.buildings.filter(b=>b.owner===s.owner&&b.kind==='barracks'&&!b.stage)
  if(!m){
    requireArmy(!world.tiles.some(t=>t.owner===2)&&!pop?.removed&&s.workers.every(w=>w.owner===1)&&!world.buildings.some(b=>['barracks','watchtower','frontierFort'].includes(b.kind)),'缺少軍隊')
    return
  }
  const d=m.data,dead=d.fallen,army=d.units
  const teams=structuredClone(cfg.teams)
  if(s.match){
    const options=s.match.options
    for(const owner of [1,2]){
      const {name,color}=nation(options,owner)
      Object.assign(teams[owner],{name,color:owner===2&&options.nations[0]===options.nations[1]?rules.sameColors:color})
    }
  }
  requireArmy(pop&&s.frontier&&JSON.stringify(d.teams)===JSON.stringify(teams),'勢力登錄')
  if(!s.match){
    const red=m.stats(2),expected=d.mode==='peace'?new Set<number>():homeland(world)
    requireArmy(red.land.size===expected.size&&[...red.land].every(k=>expected.has(k))&&
      !red.stock.length&&red.initial===red.fallen+red.population,'敵軍領地與人口')
  }
  unique([...s.workers,...dead].map(a=>a.id))
  unique(army.map(u=>u.id))
  unique(d.posts.map(p=>p.id))
  unique(d.rallies.map(r=>r.site))
  unique(d.queue.map(q=>q.id))
  unique([...army.map(u=>u.id),...d.queue.map(q=>q.resident).filter(Boolean)])
  unique(d.queue.flatMap(q=>q.spot?[index(world,q.spot)]:[]))
  const removed=dead.filter(f=>f.owner===s.owner)
  requireArmy(removed.length===pop.removed&&m.enemyCount+dead.length-removed.length===d.opponents,'傷亡人數')
  if(s.match){
    const base=residentOffset(s.owner)
    for(const a of [...s.workers,...dead])requireArmy(a.owner===s.owner&&a.id>base&&a.id<=base+pop.initial+pop.added,'居民所屬')
  }else{
    for(const a of [...s.workers,...dead])requireArmy(a.owner===1?a.id<=pop.initial+pop.added:
      a.id>1000000&&a.id<=1000000+d.opponents,'人口身分')
    for(const w of s.workers)requireArmy(w.owner===1||m.units.has(w.id),'敵方必須為軍人')
  }
  for(const f of dead)requireArmy(inBounds(world,f.cell)&&f.tick<=s.tick,'陣亡資料')
  for(const k of ['sword','bow'] as const){
    requireArmy(d.losses[k]===removed.filter(v=>weapon(v.role)===k).length&&l.ledger.consumed[k]===d.losses[k]&&
      d.trained[k]===d.losses[k]+army.filter(u=>u.owner===s.owner&&weapon(u.role)===k).length,'裝備帳本')
  }
  for(const g of d.groups){unique(g);requireArmy(g.every(id=>m.units.get(id)?.owner===s.owner),'編隊')}
  for(const u of army){
    const w=s.person(u.id)!,def=cfg.units[u.role]
    requireArmy(w.owner===u.owner&&w.profession==='general'&&!w.cargo&&!w.tool&&w.speed===def.speed&&u.hp<=def.hp&&
      [u.dest,u.origin,u.anchor].every(p=>inBounds(world,p))&&u.lastShot<=s.tick&&u.hit<=s.tick&&
      u.ready===(u.lastShot?u.lastShot+def.cooldown:0)&&(!u.wave||u.owner===2&&u.wave<=cfg.enemy.waves.length),'軍人')
    requireArmy(!u.target||m.unit(u.target)&&m.unit(u.target)!.owner!==u.owner,'目標')
    requireArmy(!u.station?!u.inside:m.post(u.station)?.owner===u.owner&&u.action==='enter'&&
      distance(m.post(u.station)!.cell,u.dest)<=cfg.radius&&(!u.inside||!distance(w.cell,u.dest)),'駐軍')
  }
  const base=(id:number)=>barracks.find(b=>b.id===id)
  for(const q of d.queue){
    const b=base(q.site),w=s.person(q.resident)
    requireArmy(b&&q.id<=d.serial&&q.work<cfg.units[q.role].training&&
      (q.resident?w?.owner===s.owner&&w.profession==='general'&&!w.cargo&&!w.tool&&(!q.spot||inBounds(world,q.spot)&&distance(b,q.spot)<=2):
        !q.spot&&!q.work),'訓練訂單')
  }
  for(const r of d.rallies)requireArmy(base(r.site)&&inBounds(world,r.cell),'集合地')
  for(const b of barracks){
    const ports=l.ports.filter(p=>p.building===b)
    requireArmy(ports.length===2&&ports.some(p=>p.port==='output')&&ports.some(p=>p.port==='input'),'兵營收發')
    for(const p of ports)for(const k of materials){
      const amount=k==='sword'||k==='bow'?quota(d.queue.filter(q=>q.site===b.id),k):0
      requireArmy((k==='sword'||k==='bow'||!p.stock[k])&&(p.port!=='input'||p.capacity===cfg.input&&p.limit[k]===amount),'兵營物資')
    }
  }
  for(const p of d.posts){
    const b=world.buildings.find(b=>b.id===p.id)
    requireArmy(p.fixed?p.kind==='frontierFort'&&world.barriers.has(index(world,p.cell))&&
      !distance(p.cell,p.id===central?s.match?.objective??cfg.objective:cfg.base)&&[central,redoubt].includes(p.id):
      b?.kind===p.kind&&!b.stage&&!distance(b,p.cell),'據點')
    requireArmy(p.progress<cfg.capture&&p.hp<=cfg[p.kind].hp&&inBounds(world,p.cell)&&(!p.progress||p.captor&&p.captor!==p.owner),'占領進度')
    const g=army.filter(u=>u.station===p.id)
    unique(g.map(u=>index(world,u.dest)))
    requireArmy(g.length<=defs[p.kind].military,'駐軍容量')
  }
  for(const b of world.buildings)if(!b.stage&&defs[b.kind].military)requireArmy(m.post(b.id),'防守據點')
  if(s.match)requireArmy(d.mode==='peace'&&!d.opponents&&d.begin===rules.preparation&&
    d.posts.filter(p=>p.fixed).length===1&&m.post(central)?.fixed&&army.every(u=>!u.wave),'遭遇戰')
  else requireArmy(d.mode==='peace'?!d.opponents&&!d.posts.some(p=>p.fixed):m.post(central)?.fixed&&m.post(redoubt)?.fixed,'試煉')
  requireArmy(d.hold<=cfg.hold&&!!d.winner===(d.hold===cfg.hold),'勝負')
  for(const shot of d.shots)requireArmy([shot.from,shot.to].every(p=>inBounds(world,p))&&shot.tick<=s.tick,'箭矢')
  for(const c of d.orders){
    if('cell' in c)requireArmy(inBounds(world,c.cell),'命令位置')
    if('ids' in c)requireArmy(c.ids.every(id=>m.units.get(id)?.owner===s.owner),'命令部隊')
    if('site' in c)requireArmy(base(c.site),'命令兵營')
    if('order' in c)requireArmy(d.queue.some(q=>q.id===c.order),'命令訂單')
    if(c.type==='march'&&c.action==='attack')requireArmy(!!m.unit(c.target)&&m.hostile(s.owner,m.unit(c.target)!.owner),'命令目標')
  }
}
