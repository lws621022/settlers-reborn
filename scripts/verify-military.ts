import {trial,drill} from '../src/simulation/military/trial'
import cfg from '../src/data/military.json'
import {readFileSync,writeFileSync} from 'node:fs'
import {capture,snapshot} from '../src/save/snapshot'
import {restore} from '../src/save/restore'
import {seal,decode,serialize} from '../src/save/codec'
import {digest} from '../src/save/checksum'
import {strict as assert} from 'node:assert'

const game=trial('quick'),s=game.crew,m=s.military!,d=m.data
const outcomes:object[]=[]
for(const path of ['demo.settlers.json','industry.settlers.json','atlas-v09.settlers.json','frontier-v010.settlers.json','training-v011.settlers.json']){
 const original=readFileSync('docs/'+path,'utf8'),source=JSON.parse(original).schemaVersion
 assert.equal(source,outcomes.length+1)
 const file=await decode(original)
 assert.equal(file.schemaVersion,6)
 const old=restore(file.state)
 assert.equal(!!old.crew.military,source===5)
 outcomes.push({path,source,tick:old.crew.tick,version:file.schemaVersion})
 old.crew.destroy()
}
let sent=false
const phases=new Set<string>()
let compare:ReturnType<typeof restore>|undefined
let from=0
for(let i=0;i<22000;i++){
 if(drill(s)&&!sent){
   sent=true
   m.command({type:'march',ids:d.units.filter(u=>u.owner===1).map(u=>u.id),cell:cfg.objective,action:'advance',target:0,formation:'square'})
 }
 game.simulation.advance(.05)
 if(compare){
   compare.simulation.advance(.05)
   if(s.tick===from+10000){
     const lhs=await digest(capture(game)),rhs=await digest(capture(compare))
     assert.equal(lhs,rhs)
     outcomes.push({phase:'continuous',tick:from,ticks:10000,lhs,rhs})
     compare.crew.destroy()
     compare=undefined
   }
 }
 const phase=d.queue.some(q=>q.work>5)?'training':d.fallen.some(f=>f.tick===s.tick)?'death':
   d.posts[0].progress?'capture':d.hits&&!d.fallen.length?'battle':d.winner?'result':''
 if(!phase||phases.has(phase))continue
 phases.add(phase)
 console.log(phase,s.tick)
 const file=await decode(serialize(await seal(snapshot(game,{name:phase,slot:'manual'}))))
 const a=restore(file.state)
 const b=restore(capture(game))
 const ticks=100
 if(phase==='battle'){compare=restore(file.state);from=s.tick}
 assert.equal(await digest(capture(a)),await digest(capture(game)))
 for(let t=0;t<ticks;t++){a.simulation.advance(.05);b.simulation.advance(.05)}
 const lhs=await digest(capture(a)),rhs=await digest(capture(b))
 assert.equal(lhs,rhs)
 outcomes.push({phase,tick:s.tick,ticks,lhs,rhs})
 a.crew.destroy();b.crew.destroy()
}
assert.equal(phases.size,5)
assert(from&&!compare)
s.logistics!.ledger.verify()
s.logistics!.population!.verify()
writeFileSync('docs/v012-military-replay.json',JSON.stringify(outcomes,null,2)+'\n')
console.log('通過',d.hits,d.fallen.length,d.winner)
