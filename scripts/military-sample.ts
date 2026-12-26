import {decode} from '../src/save/codec'
import {restore} from '../src/save/restore'
import type {Game} from '../src/save/schema'
import type {MapSession} from '../src/session'
import {trial,drill} from '../src/simulation/military/trial'
import {central} from '../src/simulation/military/capture'
import cfg from '../src/data/military.json'
import type {Cell} from '../src/world/hex'

declare global {
 interface Window {
   deploySample?:(file:string,ms:number)=>Promise<unknown>
   album?:(phase:string)=>unknown
 }
}
const heap=()=> (performance as Performance&{memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize
const stats=(v:number[])=>{
  const a=v.slice().sort((a,b)=>a-b),q=(p:number)=>a[Math.ceil(a.length*p)-1]??0
  return {samples:a.length,mean:a.reduce((x,y)=>x+y,0)/Math.max(a.length,1),p50:q(.5),p95:q(.95),p99:q(.99),max:q(1)}
}
export function measureArmy(access:{load(g:Game):void;current():MapSession;freeze(v:boolean):void}){
 const center=(p:Cell,zoom=1.45)=>{
   const {map,camera}=access.current(),a=map.center(p)
   camera.zoomTo(zoom);camera.move(a.x,a.y-53)
 }
 access.freeze(true)
 window.deploySample=async(file,ms)=>{
   const start=performance.now()
   const g=restore((await decode(file)).state)
   access.load(g)
   const {crew:s,simulation}=g,m=s.military!,l=s.logistics!,d=m.data
   const initial=s.workers.length,blue=m.units.size-m.enemyCount,red=m.enemyCount,from=s.tick
   center({col:84,row:65},ms?.78:.69)
   if(!ms)return {tick:s.tick,initial,blue,red}
   const loadMs=performance.now()-start
   await new Promise(resolve=>setTimeout(resolve,1200))
   const stages:Record<string,number[]>={}
   function instrument(target:object,key:string,name:string){
     const object=target as Record<string,(...args:unknown[])=>unknown>,fn=object[key],series:number[]=stages[name]=[]
     object[key]=function(...args){
       const t=performance.now()
       const result=fn.apply(this,args)
       series.push(performance.now()-t)
       return result
     }
   }
   instrument(l,'validate','economy')
   instrument(l,'dispatch','dispatch')
   instrument(s.routes,'process','routeBudget')
   instrument(access.current(),'present','view')
   instrument(access.current().scene.workers,'update','unitRender')
   instrument(access.current().fog!,'update','fog')
   instrument(s.frontier!.vision,'update','playerSight')
   instrument(m.red,'update','redSight')
   const frames:number[]=[],updates:number[]=[],paths:number[]=[],military:number[]=[],queue:number[]=[],waits:number[]=[]
   const fighters=new Set<number>(),targets=new Set<number>(),working=new Set<number>()
   let peak=0,peakWorkers=0
   const hits=d.hits,deaths=d.fallen.length
   s.onSample=()=>{
     updates.push(s.lastMs);paths.push(s.routes.lastMs);military.push(m.lastMs);queue.push(s.routes.size);waits.push(...s.routes.lastWaits)
     let count=0,busy=0
     for(const u of d.units){
       if(u.target)targets.add(u.id)
       if(u.lastShot===s.tick)fighters.add(u.id)
       if(u.lastShot&&s.tick-u.lastShot<cfg.units[u.role].cooldown)count++
     }
     for(const w of s.workers)if(!w.duty&&w.jobId){working.add(w.id);busy++}
     peakWorkers=Math.max(peakWorkers,busy);peak=Math.max(peak,count)
   }
   const heapStart=heap(),t0=performance.now()
   simulation.speed=4
   access.freeze(false)
   let prev=t0
   await new Promise<void>(done=>{
     function frame(t:number){
       if(t>prev)frames.push(t-prev)
       prev=t
       if(t-t0>=ms)done()
       else requestAnimationFrame(frame)
     }
     requestAnimationFrame(frame)
   })
   access.freeze(true)
   const wallMs=performance.now()-t0,heapEnd=heap()
   s.onSample=undefined
   l.ledger.verify(false);l.population!.verify(false);l.shipping.audit();l.industry.audit()
   return {initial,civilians:initial-blue-red,blue,red,from,to:s.tick,wallMs,loadMs,heapStart,heapEnd,
     fps:frames.length*1000/wallMs,frameMs:stats(frames),simMs:stats(updates),militaryMs:stats(military),
     pathMs:stats(paths),queue:stats(queue),waitTicks:stats(waits),
     stagesMs:Object.fromEntries(Object.entries(stages).map(([k,a])=>[k,stats(a)])),
     attackers:fighters.size,hadTarget:targets.size,peakInCooldown:peak,hits:d.hits-hits,dead:d.fallen.length-deaths,
     activeCivilians:working.size,peakWorkers,populationErrors:l.population!.errors,assetErrors:l.ledger.errors}
 }
 const campaign=trial('quick')
 let sent=false
 window.album=phase=>{
   access.freeze(true)
   const loss=phase==='defeat'
   const game=loss?trial('quick'):campaign,{crew:s,simulation}=game,m=s.military!,d=m.data,l=s.logistics!
   if(access.current().crew!==s)access.load(game)
   let focus:Cell={col:69,row:65},zoom=1.65
   for(let i=0;i<16000;i++){
     const ready=drill(s)
     if(ready&&phase==='company')break
     if(ready&&!loss&&!sent){
       sent=true
       const ids=d.units.filter(u=>u.owner===1).map(u=>u.id)
       m.command({type:'group',ids,slot:1})
       m.command({type:'march',action:'advance',ids,target:0,formation:'square',cell:cfg.objective})
     }
     simulation.advance(.05)
     const b=simulation.world.buildings.find(b=>b.kind==='barracks')
     if(phase==='construction'&&b?.stage==='walls'){focus=b;break}
     const porter=s.workers.find(w=>w.cargo?.kind==='sword'||w.cargo?.kind==='bow')
     if(phase==='delivery'&&porter){focus=porter.cell;zoom=2.1;access.current().scene.workers.selected=porter;break}
     if(phase!=='delivery')access.current().scene.workers.selected=undefined
     if(phase==='training'&&d.queue.some(q=>q.work>190))break
     if(phase==='fog'&&sent&&d.units.some(u=>u.owner===1&&s.person(u.id)!.cell.col>=78)){focus={col:79,row:65};zoom=1.22;break}
     if(phase==='capture'&&m.post(central)!.progress>55){focus=cfg.objective;break}
     if(phase==='battle'&&d.shots.length&&d.hits>38&&d.shots.some(a=>s.tick-a.tick===4)){
       const arrow=d.shots.find(a=>s.tick-a.tick===4)!
       focus={col:Math.round((arrow.from.col+arrow.to.col)/2),row:Math.round((arrow.from.row+arrow.to.row)/2)}
       zoom=1.55;break
     }
     if(phase==='victory'&&d.winner===1||loss&&d.winner===2){focus=cfg.objective;zoom=1.06;break}
     if(i===15999)throw Error('未達場景 '+phase)
   }
   center(focus,zoom)
   l.ledger.verify(false)
   return {tick:s.tick,phase,trained:d.trained,shots:d.shots.length,hits:d.hits,winner:d.winner,
     occupation:m.post(central)!.progress,focus:{col:focus.col,row:focus.row},cargo:s.workers.filter(w=>w.cargo).map(w=>w.cargo?.kind)}
 }
}
