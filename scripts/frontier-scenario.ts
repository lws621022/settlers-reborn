import type { Game } from '../src/save/schema'
import { distance, type Cell } from '../src/world/hex'
import { defaults } from '../src/world/atlas'
import { generateRegion } from '../src/world/regions'
import { startRegion } from '../src/simulation/expedition'
import { districtCrew } from './district-crew'
import { orders } from './atlas-sample'
import { radius } from '../src/simulation/territory/influence'
import { industrySummary } from './industry-sample'

export function district(size:number,count:number,fog:boolean,type=defaults.type) {
  return startRegion(generateRegion({...defaults,size,type,seed:size===512&&count>=500?240619:defaults.seed}),{
    population:count,free:true,fast:true,unlimited:true,outside:true,fog,
    supplies:{log:100,stone:100,plank:90,iron:16}
  },count>=100?districtCrew(count):undefined)
}
export function location(game:Game,near?:Cell){
  const s=game.crew, f=s.frontier!, w=s.changes.world,c=s.logistics!.construction
  return [...f.owned].map(k=>w.tiles[k]).filter(t=>distance(t,w.buildings[0])>=7)
    .sort((a,b)=>near?distance(a,near)-distance(b,near):a.row-b.row||a.col-b.col)
    .find(t=>!c.preview('expansionOutpost',t).reason)
}

export function scenario(game:Game,comparison=false,priority=false){
  const s=game.crew, f=s.frontier!, l=s.logistics!, c=l.construction, w=s.changes.world
  const schedule=orders(game)
  const count=s.workers.length,staff=new Set<number>()
  const counters={peakJobs:0,peakWorking:0,peakMoving:0,peakOwned:f.initial.size,overlap:0,initialOwned:f.initial.size,
    jobSamples:0,observations:0,firstExpansion:0,firstRemoval:0,visionMs:0,territoryMs:0,simMs:0,pathMs:0,peakTick:0}
  const goal={col:w.buildings[0].col+5,row:w.buildings[0].row-3}
  const placement:Record<string,number>={}
  const outpost=comparison?undefined:location(game,priority?w.buildings[0].entrances[0]:undefined)
  if(!comparison&&!outpost)throw Error('無合法哨站位置')
  let restored=false
  function sample(){
    const t=s.tick
    counters.simMs+=s.lastMs
    counters.visionMs+=f.vision.lastMs
    counters.pathMs+=s.routes.lastMs
    counters.territoryMs+=f.lastMs
    counters.peakTick=Math.max(counters.peakTick,s.lastMs)
    counters.peakOwned=Math.max(counters.peakOwned,f.owned.size)
    if(f.owned.size>f.initial.size&&!counters.firstExpansion)counters.firstExpansion=t
    if(c.demolished&&!counters.firstRemoval)counters.firstRemoval=t
    if(t%20===1){
      const busy=s.workers.filter(v=>v.jobId||l.shipping.get(v))
      counters.peakWorking=Math.max(counters.peakWorking,s.workers.filter(v=>v.state==='Working').length)
      counters.peakMoving=Math.max(counters.peakMoving,s.workers.filter(v=>v.next).length)
      counters.peakJobs=Math.max(counters.peakJobs,busy.length)
      counters.jobSamples+=busy.length
      counters.observations++
      busy.forEach(v=>staff.add(v.id))
      if(f.vision.fog&&t%200===1)counters.overlap=Math.max(counters.overlap,f.vision.counts.reduce((a,v)=>Math.max(a,v),0))
      l.ledger.verify(false);l.population!.verify(false)

    }
    if(comparison){
      schedule()
      if(t===321)for(const tile of w.tiles){
        if(distance(tile,goal)>5||distance(tile,w.buildings[0])<3)continue
        const plan=c.preview('mill',tile)
        const key=plan.reason||(plan.waiting?'可預約清場':'可放置')
        placement[key]=(placement[key]??0)+1
      }
      return
    }
    if(t===1){
      c.place('expansionOutpost',outpost!)
      l.population!.target('general',0)
      f.exploration.command({type:'target',cell:{col:goal.col+10,row:goal.row+1}})
      if(count>=100){
        l.population!.target('forester',4);l.population!.target('builder',8);l.population!.target('porter',48)
      }
    }
    if(t%400===201){
      const n=Math.floor(t/400)
      f.exploration.command({type:'target',cell:{col:goal.col+(n%2?7:-17),row:goal.row+(n%4<2?13:-9)}})
    }
    if(t%40===1){
      const first=f.sources.values().next().value
      if(first&&first.reach===radius&&!c.demolished)c.request(first.id,'remove')
      if(c.demolished&&!restored&&outpost){c.place('expansionOutpost',outpost);restored=true}
      if((!priority||c.demolished)&&t>160 && c.sites.size && c.sites.size<10){
        const kinds=['mill','well','farm','nursery','depot','windmill','bakery','well','mill'] as const
        const k=kinds[c.sites.size-1]
        const p=[...f.initial].map(i=>w.tiles[i]).filter(a=>distance(w.buildings[0],a)<=8&&w.buildings.every(b=>distance(b,a)>=3))
          .sort((a,b)=>distance(a,w.buildings[0])-distance(b,w.buildings[0])).find(a=>!c.preview(k,a).reason)
        if(p&&c.sites.size-c.completed+c.demolished<4)c.place(k,p)
      }
    }
  }
  const summary=()=>({...industrySummary(game),...counters,outpost:outpost&&[outpost.col,outpost.row],placement,
    explored:f.vision.explored,visible:f.vision.visible,demolished:c.demolished,owned:f.owned.size,
    explorers:f.exploration.completed,gateTicks:l.shipping.gateTicks,active:staff.size,averageJobs:counters.jobSamples/counters.observations})
  return {sample,summary}
}
