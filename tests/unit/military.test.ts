import {describe,it,expect,beforeAll} from 'vitest'
import {capture} from '../../src/save/snapshot'
import {restore} from '../../src/save/restore'
import type {SimulationState} from '../../src/save/schema'
import {quota} from '../../src/simulation/military/recruitment'
import {trial,drill} from '../../src/simulation/military/trial'
import {canSee,resolve,reach} from '../../src/simulation/military/combat'
import {central,occupy} from '../../src/simulation/military/capture'
import {index,distance} from '../../src/world/hex'
import cfg from '../../src/data/military.json'
import {sum} from '../../src/simulation/logistics/inventory'

let delivery:SimulationState,training:SimulationState,ready:SimulationState,battle:SimulationState
beforeAll(()=>{
 const g=trial('quick'),s=g.crew,d=s.military!.data
 for(let i=0;i<15000;i++){
   if(!ready&&drill(s)){
     ready=capture(g)
     s.military!.command({type:'march',action:'advance',ids:d.units.filter(u=>u.owner===1).map(u=>u.id),cell:cfg.objective,target:0,formation:'line'})
   }
   g.simulation.advance(.05)
   if(!delivery&&s.workers.some(w=>w.cargo?.kind==='sword'))delivery=capture(g)
   if(!training&&d.queue.some(q=>q.work>10))training=capture(g)
   if(d.hits>0){battle=capture(g);break}
 }
 expect(delivery&&training&&ready&&battle).toBeTruthy()
},30000)
describe('兵營收發與人口',()=>{
 it('A–C · 在途武器尚未投入，實際送達並在場工作才可換裝',()=>{
   const g=restore(delivery),s=g.crew,m=s.military!,l=s.logistics!
   expect(m.data.trained.sword).toBe(0)
   const q=m.data.queue[0]
   expect(q.work).toBe(0)
   const w=s.person(q.resident)!
   const input=l.ports.find(p=>p.port==='input')!
   l.shipping.unlink(input);input.paused=true
   for(let i=0;i<650;i++)g.simulation.advance(.05)
   expect(q.work).toBe(0)
   input.paused=false
   for(let i=0;i<5000&&!w.weapon;i++)g.simulation.advance(.05)
   expect(l.ledger.delivered.sword).toBeGreaterThan(0)
   expect(w.weapon).toBe('sword')
   expect(s.residents).toBe(l.population!.initial)
   expect(l.ledger.balance('sword').difference).toBe(0)
 })
 it('D · 訓練暫停、優先、運送途中取消與完工拆除不會吃掉裝備',()=>{
   for(const snap of [delivery,training]){
     const g=restore(snap),s=g.crew,m=s.military!,l=s.logistics!,d=m.data
     const q=d.queue[0],work=q.work
     m.command({type:'pause',order:q.id})
     m.command({type:'first',order:d.queue[2].id})
     g.simulation.advance(.05)
     expect(q.work).toBe(work)
     expect(d.queue[0]).not.toBe(q)
     const workers=d.queue.map(r=>s.person(r.resident)!)
     for(const a of d.queue)m.command({type:'cancel',order:a.id})
     g.simulation.advance(.05)
     expect(workers.every(w=>!w.duty)).toBe(true)
     expect(sum(l.ports.find(p=>p.port==='input')!.stock)).toBe(0)
     l.construction.request(q.site,'remove');g.simulation.advance(.05)
     expect(l.construction.sites.has(q.site)).toBe(false)
     l.shipping.audit();l.ledger.verify()
     restore(capture(g)).crew.destroy()
   }
 })
 it('兵營輸入未滿時先留優先訓練的武器，缺人訂單不預約',()=>{
   const first=training.military!.data.queue[0]
   const paused=Array.from({length:cfg.input},(_,i)=>({...first,role:'swordsman' as const,resident:i+1,paused:true}))
   const q=[...paused,{...first,role:'archer' as const,resident:99,paused:false}]
   expect(quota(q,'sword')).toBe(cfg.input-1)
   expect(quota(q,'bow')).toBe(1)
   q.at(-1)!.resident=0
   expect(quota(q,'sword')).toBe(cfg.input)
   expect(quota(q,'bow')).toBe(0)
   const g=restore(ready),m=g.crew.military!
   for(let i=0;i<4;i++)m.command({type:'train',site:first.site,role:'archer'})
   g.simulation.advance(.05)
   expect(m.data.queue.filter(x=>x.resident)).toHaveLength(2)
   expect(m.data.queue.filter(x=>!x.resident).every(x=>!x.spot&&!x.work)).toBe(true)
   restore(capture(g)).crew.destroy()
 })
 it('Q · 拒絕重複預約、偽造士兵、裝備與敵軍掛接民用倉儲',()=>{
   for(const mutate of [
     (v:SimulationState)=>{v.military!.data.queue[1].resident=v.military!.data.queue[0].resident},
     (v:SimulationState)=>{v.military!.data.units[0].id=1},
     (v:SimulationState)=>{v.military!.data.trained.bow++},
     (v:SimulationState)=>{Object.assign(v.crew.workers[0],{owner:2})},
     (v:SimulationState)=>{v.military!.data.posts[0].owner=5},
   ]){
     const bad=structuredClone(training);mutate(bad);expect(()=>restore(bad)).toThrow()
   }
 })
})
describe('戰鬥、控制權及視野',()=>{
 it('F–I、O、P · 敵我無共享視野，指定攻擊不可見敵人會被拒絕',()=>{
   const {crew:s}=restore(ready),m=s.military!,a=m.data.units.find(u=>u.owner===1)!,b=m.data.units[0]
   expect(m.stats(2).land.size).toBe(61)
   expect(m.stats(2).stock).toEqual([])
   expect(m.stats(2).population).toBe(8)
   expect(m.stats(1).population).toBe(26)
   expect(m.factions.relation(2,1)).toBe('hostile')
   expect(m.factions.relation(1,0)).toBe('neutral')
   expect(canSee(m,a,b.id)||canSee(m,b,a.id)).toBe(false)
   expect(m.eye(2).live(cfg.base)).toBe(true)
   expect(m.eye(1).live(cfg.base)).toBe(false)
   m.march([a],'attack',cfg.base,'line',b.id)
   expect(a.target).toBe(0)
   expect(reach(a)).toBe(cfg.units[a.role].range)
 })
 it('E–I · 冷卻、距離、單次死亡、清場與身分缺口',()=>{
   const g=restore(battle),s=g.crew,m=s.military!,l=s.logistics!,d=m.data
   const roles=new Set<string>(),seen=new Map<number,number>(),initial=s.residents
   for(let i=0;i<3000;i++){
     g.simulation.advance(.05)
     for(const u of d.units)if(u.lastShot===s.tick){
       if(seen.has(u.id))expect(s.tick-seen.get(u.id)!).toBeGreaterThanOrEqual(cfg.units[u.role].cooldown)
       seen.set(u.id,s.tick);roles.add(u.role)
       if(u.target)expect(distance(s.person(u.id)!.cell,s.person(u.target)!.cell)).toBeLessThanOrEqual(reach(u))
     }
     if(d.fallen.some(f=>f.tick===s.tick)){
       const count=d.fallen.length
       resolve(m)
       expect(d.fallen).toHaveLength(count)
       for(const a of d.fallen)expect(s.person(a.id)).toBeUndefined()
     }
   }
   expect(roles.size).toBe(2)
   expect(l.population!.removed).toBeGreaterThan(0)
   expect(l.population!.removed).toBe(d.losses.sword+d.losses.bow)
   expect(s.residents+l.population!.removed).toBe(initial)
   expect(s.traffic.occupants.size).toBe(s.workers.length)
   l.ledger.verify();l.population!.verify()
   restore(capture(g)).crew.destroy()
 },20000)
 it('J–L · 編隊採唯一終點，警戒塔限三人，堡壘進出並拒絕拆除值勤據點',()=>{
   const g=restore(ready),s=g.crew,m=s.military!,d=m.data,us=d.units.filter(u=>u.owner===1)
   for(const kind of ['watchtower','frontierFort']){
     const p=d.posts.find(v=>v.kind===kind&&!v.fixed)!
     m.command({type:'march',action:'enter',ids:us.map(u=>u.id),target:p.id,formation:'square',cell:p.cell})
     for(let i=0;i<1400;i++)g.simulation.advance(.05)
     const guard=us.filter(u=>u.station===p.id)
     expect(guard).toHaveLength(kind==='watchtower'?3:6)
     expect(guard.filter(u=>u.inside).length).toBeGreaterThan(0)
     expect(new Set(guard.map(u=>index(g.simulation.world,u.dest))).size).toBe(guard.length)
     expect(m.removal(p.id)).not.toBe('')
     m.march(us,'leave',{col:69,row:68},'square',0)
     expect(m.removal(p.id)).toBe('')
     expect(new Set(us.map(u=>index(g.simulation.world,u.dest))).size).toBe(us.length)
   }
 })
 it('M、S · 進攻中央時遇到爭奪停表，成功守滿 120 秒',()=>{
   const g=restore(ready),s=g.crew,m=s.military!,d=m.data,p=m.post(central)!
   m.command({type:'march',action:'advance',ids:d.units.filter(u=>u.owner===1).map(u=>u.id),cell:cfg.objective,target:0,formation:'line'})
   let contested=0
   for(let i=0;i<5000&&!d.winner;i++){
     const old=d.hold
     g.simulation.advance(.05)
     if(p.contested){expect(d.hold).toBe(old);contested++}
   }
   expect(contested).toBeGreaterThan(0)
   expect(d.winner).toBe(1);expect(d.hold).toBe(cfg.hold)
   expect(restore(capture(g)).crew.military!.data.winner).toBe(1)
 })
 it('M、N、S · 控制和民用土地分離，無干預時赤崖守軍勝',()=>{
   const g=restore(ready),s=g.crew,m=s.military!,d=m.data,p=m.post(central)!
   for(let i=0;i<7000&&!d.winner;i++)g.simulation.advance(.05)
   expect(d.winner).toBe(2);expect(d.hold).toBe(cfg.hold)
   const f=s.frontier!,k=index(g.simulation.world,p.cell)
   expect(f.control.get(k)).toBe(2)
   expect(f.owned.has(k)).toBe(false)
   const old=s.residents
   occupy(m)
   expect(s.residents).toBe(old)
   s.logistics!.ledger.verify()
 })
})
