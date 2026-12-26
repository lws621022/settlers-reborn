import {readFile,writeFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
import {isDeepStrictEqual} from 'node:util'
import {district,scenario} from './frontier-scenario'
import {digest} from '../src/save/checksum'
import {capture} from '../src/save/snapshot'

type Row={size:number;count:number;fog:boolean;comparison?:boolean;ticks:number;[key:string]:unknown}
const main='docs/territory-'
const arg=(key:string)=>process.argv.includes('--'+key)
// Match the historical stop tick even when browser samples cover slightly different durations.
const archive=JSON.parse(await readFile('docs/maps-scale-verification.json','utf8')).find((v:Row)=>v.count===1000)
const base=JSON.parse(await readFile('docs/maps-scale.json','utf8')).samples.find((v:{requested:number})=>v.requested===1000)
assert.equal(archive.placement['工人正在使用此格'],72)
const control=district(base.size,archive.count,false)
const comparisonRun=scenario(control,true)
control.crew.onSample=comparisonRun.sample
while(control.crew.tick<archive.ticks)control.simulation.advance(.05)
const measured=comparisonRun.summary()
const paired={size:base.size,seed:measured.seed,forest:control.simulation.world.atlas!.settings.forest,ticks:archive.ticks,
  count:archive.count,before:{placement:archive.placement,buildings:base.buildings,deliveries:base.deliveries,gateTicks:base.gateTicks,retries:base.retries},
  after:{placement:measured.placement,buildings:measured.buildings,deliveries:measured.deliveries,gateTicks:measured.gateTicks,
    retries:measured.retries,active:measured.active,peakWorking:measured.peakWorking,balanceErrors:measured.balanceErrors,populationErrors:measured.populationErrors}}
assert.equal(paired.seed,base.seed)
assert.equal(paired.forest,base.forest??52)
assert(measured.buildings>0&&measured.placement['可預約清場']>0)
assert.equal(measured.balanceErrors+measured.populationErrors,0)
control.crew.destroy()
console.log('同 tick 對照',paired)
if(arg('write'))await writeFile(main+'comparison.json',JSON.stringify(paired,null,2)+'\n')
else assert.deepEqual(paired,JSON.parse(await readFile(main+'comparison.json','utf8')))
const rows:Row[]=JSON.parse(await readFile(main+'final.json','utf8')).samples
if(arg('control'))rows.length=0
if(!arg('partial')){
  if(!arg('control')){
  assert.equal(rows.length,25)
  for(const size of [128,256,512])for(const count of [20,100,500,1000])for(const fog of [true,false]){
    const v=rows.find(x=>!x.comparison&&x.size===size&&x.count===count&&x.fog===fog)
    assert(v&&v.initial===count&&v.firstExpansion&&v.firstRemoval&&v.deliveries)
  }
  }
  if(!arg('control')){
    const repeat=JSON.parse(await readFile(main+'repeat.json','utf8')).samples
    assert.equal(repeat.length,4)
    rows.push(...repeat)
  }
  const run=JSON.parse(await readFile(main+'endurance.json','utf8'))
  assert(run.wallMs>=1800000 && run.final.ticks>=144000 && run.timeline.length===30)
  assert(run.final.firstExpansion&&run.final.firstRemoval)
  rows.push({...run.final,size:run.size,count:run.people,fog:true})
}
const results=[]
const timing=new Set(['simMs','pathMs','peakTick','visionMs','territoryMs'])
for(const row of rows){
  const {size,count,fog,ticks,comparison}=row
  const g=district(size,count,fog), s=g.crew
  const {sample,summary}=scenario(g,comparison,ticks<144000)
  s.onSample=sample
  while(s.tick<ticks)g.simulation.advance(.05)
  const replay=summary()
  const diff:string[]=[]
  for(const [k,val] of Object.entries(JSON.parse(JSON.stringify(replay)))){
    if(!timing.has(k)&&!isDeepStrictEqual(val,row[k]))diff.push(k)
  }
  assert.equal(replay.balanceErrors+replay.populationErrors,0)
  // Compare exactly the signed-off V0.10 columns. No military state may enter this fixture.
  const {military,...legacy}=capture(g)
  assert.equal(military,null)
  const result={size,count,fog,ticks,comparison:!!comparison,sha256:await digest(legacy),diff}
  results.push(result)
  console.log(size,count,fog,ticks,diff.length?diff.join(','):'一致')
  s.destroy()
}
if(arg('partial')||arg('control'))await writeFile('tmp/partial10.json',JSON.stringify(results))
else if(arg('write'))await writeFile(main+'replay.json',JSON.stringify(results,null,2)+'\n')
else assert.deepEqual(results,JSON.parse(await readFile(main+'replay.json','utf8')))
assert.equal(results.filter(x=>x.diff.length).length,0,'重播有差異')
