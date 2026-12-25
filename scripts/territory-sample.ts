import {district,scenario} from './frontier-scenario'
import type {Game} from '../src/save/schema'
import type {MapSession} from '../src/session'
import {location} from './frontier-scenario'
import {distance} from '../src/world/hex'
declare global { interface Window { frontierSample?:unknown; frontierStep?:(phase:string)=>unknown } }
const heap=()=> (performance as Performance&{memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize
function stats(data:number[]){
 const sorted=data.slice().sort((a,b)=>a-b)
 const q=(n:number)=>sorted[Math.ceil(n*sorted.length)-1]
 return {n:sorted.length,p50:q(.5),p95:q(.95),p99:q(.99),max:q(1),mean:data.reduce((a,b)=>a+b,0)/data.length}
}
export function run(access:{load:(game:Game)=>void;freeze:(v:boolean)=>void;current:()=>MapSession},renderer?:object){
 const q=new URLSearchParams(window.location.search), size=Number(q.get('size')), count=Number(q.get('count')),fog=q.get('fog')==='1'
 const start=performance.now()
 const game=district(size,count,fog)
 access.load(game)
 const s=game.crew,l=s.logistics!,f=s.frontier!,c=l.construction
 if(q.has('photos')){
   access.freeze(true)
   let first=location(game)!
   window.frontierStep=(phase)=>{
     if(phase==='walker'){
       f.exploration.command({type:'target',cell:{col:first.col+21,row:first.row+8}})
       for(let i=0;i<210;i++)game.simulation.advance(.05)
     }else{
       const second=phase==='second'
       if(phase==='building'){
         first=[...f.owned].map(i=>s.changes.world.tiles[i]).find(p=>{
           const v=c.preview('expansionOutpost',p)
           return !v.reason&&!v.waiting
         })??location(game)!
       }
       const t=second?location(game,{col:first.col+5,row:first.row}):first
       if(!t)throw Error('無地基')
       if(phase==='building'||second)c.place('expansionOutpost',t)
       for(let i=0;i<10500;i++){
         game.simulation.advance(.05)
         if(phase==='building'&&[...c.sites.values()].some(a=>a.state==='Building'&&a.work>=130))break
         if(phase!=='building'&&f.sources.size===(second?2:1)&&[...f.sources.values()].every(v=>v.reach===8))break
       }
       if(phase==='building'&&![...c.sites.values()].some(a=>a.state==='Building'))throw Error('施工樣本未達成 '+c.message)
       if(phase==='second'&&f.sources.size!==2)throw Error('第二處哨站未完成 '+c.message)
       const session=access.current(),p=session.map.center(first)
       session.camera.move(p.x,p.y-20)
     }
     const [a,b]=[...f.sources.values()]
     const focus=s.workers.find(w=>w.profession==='explorer')
     if(phase==='walker'&&focus){
       const session=access.current(),p=session.map.center(focus.cell)
       session.camera.move(p.x,p.y-40)
       session.scene.workers.selected=focus
     }
     return {sites:[...c.sites.values()].map(a=>[a.state,a.work]),owned:f.owned.size,overlap:b?.cells.filter(id=>a.cells.includes(id)).length,
       distance:focus&&distance(focus.cell,f.vision.world.buildings[0]),tick:s.tick}
   }
   return
 }
 const stages:Record<string,number[]>={}
 if(q.has('profile')){
   const a=access.current()
   function measure(target:object|undefined,key:string,name:string){
     if(!target)return
     const t=target as Record<string,(...args:unknown[])=>unknown>,old=t[key]
     const list:number[]=stages[name]=[]
     t[key]=function(...args){const now=performance.now();const r=old.apply(this,args);list.push(performance.now()-now);return r}
   }
   measure(a,'present','view')
   measure(a.hud,'invalidate','minimap')
   measure(a.fog,'update','fog')
   measure(a.scene.ground,'update','ground')
   measure(a.scene.workers,'update','workers')
   measure(a.scene,'update','scene')
   measure(renderer,'render','render')
 }
 const comparison=q.has('comparison'),duration=Number(q.get('ms'))
 const {sample,summary}=scenario(game,comparison,true)
 const frames:number[]=[],vision:number[]=[],paths:number[]=[],updates:number[]=[],growth:number[]=[]
 const heapStart=heap(),ready=performance.now()
 s.onSample=()=>{
   sample()
   vision.push(f.vision.lastMs);paths.push(s.routes.lastMs);updates.push(s.lastMs)
   if(f.lastMs)growth.push(f.lastMs)
 }
 game.simulation.speed=4
 let last=ready
 function frame(){
   const now=performance.now()
   frames.push(now-last)
   last=now
   if(now-ready<duration||(!comparison&&duration>6000&&!c.demolished&&now-ready<60000)){requestAnimationFrame(frame);return}
   access.freeze(true)
   l.industry.audit();l.ledger.verify(false);l.shipping.audit();l.population!.verify(false)
   window.frontierSample={...summary(),stages:Object.fromEntries(Object.entries(stages).map(([k,v])=>[k,stats(v)])),size,count,fog,comparison,heapStart,heapEnd:heap(),wallMs:now-ready,
     loadMs:ready-start,fps:1000*frames.length/(now-ready),frameMs:stats(frames),updateMs:stats(updates),sightMs:stats(vision),
     searchMs:stats(paths),expansionMs:growth.length?stats(growth):null,gateMax:l.shipping.gateMax}
 }
 requestAnimationFrame(frame)
}
