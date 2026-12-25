import {writeFile} from 'node:fs/promises'
import os from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {strict as assert} from 'node:assert'
import {district,scenario} from './frontier-scenario'

// Wall-clock endurance test. Presentation timing is measured separately in a real browser.
const game=district(256,20,true), s=game.crew
const {sample,summary}=scenario(game)
s.onSample=sample
game.simulation.speed=4
const start=performance.now()
const report={seed:s.changes.world.seed,size:256,people:s.workers.length,rate:4,os:os.release(),cpu:os.cpus()[0].model,node:process.version,
  startUTC:new Date().toISOString(),timeline:[] as unknown[],wallMs:0,final:{}}
let minute=0
while(s.tick<144000){
 const wall=performance.now()-start
 const target=Math.min(36000,Math.floor(wall/50))*4
 while(s.tick<target)game.simulation.advance(.05)
 if(s.tick>=4800*(minute+1)){
   minute++
   const x=summary()
   const row={minute,tick:s.tick,wall,heap:process.memoryUsage().heapUsed,buildings:x.buildings,deliveries:x.deliveries,owned:x.owned,visible:x.visible,explored:x.explored,excursions:x.explorers,errors:x.balanceErrors+x.populationErrors}
   console.log(row)
   report.timeline.push(row)
   await writeFile('tmp/endurance10.json',JSON.stringify(report,null,2))
 }
 if(s.tick<144000)await wait(38)
}
report.wallMs=performance.now()-start
const result=summary()
assert(result.firstExpansion&&result.firstRemoval&&result.buildings&&result.deliveries&&result.explorers)
assert.equal(result.populationErrors+result.balanceErrors,0)
assert(report.wallMs>=1800000)
report.final=result
await writeFile('docs/territory-endurance.json',JSON.stringify(report,null,2)+'\n')
s.destroy()
