import {writeFileSync,readFileSync} from 'node:fs'
import os from 'node:os'
import {strict as assert} from 'node:assert'
import {encounter} from '../src/simulation/skirmish/match'
import {defaults,type Settings} from '../src/simulation/skirmish/settings'
import cfg from '../src/data/skirmish.json'
import {inspectBasin} from '../src/simulation/skirmish/map'
const long=process.argv.includes('--long'),replay=process.argv.includes('--replay')
const unpaced=process.argv.includes('--full')
const seeds=[808,1024,240618,711,2819,567,1931,1704,3255,4711]
const host={balance:cfg.teams,node:process.version,cpu:os.cpus()[0].model,system:os.release(),start:new Date().toISOString()}
const pct=(v:number[])=>{
 v.sort((a,b)=>a-b)
 return [0.5,0.95,0.99,1].map(q=>+v[Math.ceil(v.length*q)-1].toFixed(4))
}
async function run(options:Settings){
 const g=encounter(options),m=g.crew.match!,a=g.crew.military!.data
 const start=performance.now(),basins=m.players.map(inspectBasin)
 const first=m.players.map(()=>({foundation:0,building:0,weapon:0,recruit:0,attack:0,loss:0,trainedAtLoss:0,replacement:0}))
 const samples:object[]=[],sim:number[]=[],decision:number[]=[],routing:number[]=[]
 const limit=long||replay||unpaced?72000:55000
 for(let t=1;t<=limit;t++){
   const t0=performance.now()
   g.simulation.advance(.05)
   sim.push(performance.now()-t0);decision.push(m.decisionsMs)
   routing.push(m.players[0].routes.lastMs+m.players[1].routes.lastMs)
   for(const [i,s] of m.players.entries()){
     const f=first[i],l=s.logistics!,d=s.military!.data,p=l.ledger.processed
     if(l.construction.sites.size)f.foundation||=t
     if(l.construction.completed)f.building||=t
     if(p.sword+p.bow)f.weapon||=t
     if(d.units.length)f.recruit||=t
     if(!f.attack&&d.units.some(u=>u.action==='advance'))f.attack=t
     const trained=d.trained.sword+d.trained.bow
     if(!f.loss&&d.fallen.length){f.loss=t;f.trainedAtLoss=trained}
     if(f.loss&&trained>f.trainedAtLoss)f.replacement||=t
   }
   if(long&&t%20===0)await new Promise(resolve=>setTimeout(resolve,Math.max(0,t*25-(performance.now()-start))))
   const stop=!long&&!replay&&!unpaced&&!!m.outcomeTick
   if(t%2000===0||stop||t===limit){
     const sides=m.players.map((s,i)=>{
       const l=s.logistics!,p=l.ledger.processed,d=s.military!.data,b=m.minds[i].state
       l.population!.verify(false);l.ledger.verify(false);l.shipping.audit();l.industry.audit()
       return {pop:s.residents,added:l.population!.added,buildings:l.construction.completed,
         stores:l.stores.length,space:l.stores.reduce((n,k)=>n+k.available,0),logs:l.ledger.extracted.log,stone:l.ledger.extracted.stone,
         bread:p.bread,meat:p.meat,iron:p.iron,swords:p.sword,bows:p.bow,trained:{...d.trained},active:d.units.length,deaths:d.fallen.length,
         deliveries:l.shipping.completed,gateTicks:l.shipping.gateTicks,retries:s.shippingRetries,blocked:s.blocked,
         cycles:b.cycles,stalls:b.idle,replans:b.replans,plan:b.plan,mode:b.mode,orders:d.queue.length,reinforced:b.reinforced,
         assetErrors:l.ledger.errors,populationErrors:l.population!.errors}
     })
     samples.push({tick:t,ms:performance.now()-start,heap:process.memoryUsage().heapUsed,sides,hits:a.hits,winner:a.winner})
     if(long)console.log(t,Math.round((performance.now()-start)/1000),a.hits,a.winner,sides.map(x=>[x.deliveries,x.stores,x.assetErrors]))
   }
   if(stop)break
 }
 const result={options,basins,first,firstContact:m.firstContact,outcomeTick:m.outcomeTick,winner:a.winner,
   ticks:g.crew.tick,ms:performance.now()-start,sim:pct(sim),decision:pct(decision),routing:pct(routing),samples}
 console.log(options.seed,options.nations,options.swap,m.firstContact,m.outcomeTick,a.winner)
 g.crew.destroy()
 return result
}
if(long||replay||unpaced){
 const result=await run({...defaults(),auto:true})
 assert.equal(result.ticks,72000)
 const path=long?'docs/skirmish-final-long.json':'docs/skirmish-final-full.json'
 if(replay){
   const old=JSON.parse(readFileSync(path,'utf8')).result
   assert(old.ticks===72000)
   const stable=(x:typeof result)=>JSON.stringify(x, (k,v)=>['ms','sim','heap','decision','routing'].includes(k)?undefined:v)
   assert.equal(stable(result),stable(old))
   assert(result.outcomeTick&&result.firstContact)
   console.log('Verified',result.ticks,result.samples.length)
 }else{
   writeFileSync(path,JSON.stringify({host,rate:long?2:null,result},null,2)+'\n')
   if(long)assert(result.ms>=1800000)
 }
}else{
 const cross=process.argv.includes('--cross')
 const results=[]
 for(const [i,seed] of seeds.entries()){
   for(const swap of [false,true]){
     const levels:Settings['levels']=cross?['normal','normal']:i%5===1?['easy','normal']:i%5===2?['normal','hard']:['normal','normal']
     const alternate=(!!(i%2)!==swap)!==cross
     results.push(await run({...defaults(),levels,auto:true,seed,swap,nations:alternate?['cliff','amber']:['amber','cliff']}))
     writeFileSync(cross?'docs/skirmish-cross-series.json':'docs/skirmish-final-series.json',JSON.stringify({host,results},null,2)+'\n')
   }
 }
}
