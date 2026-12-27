import {district,scenario} from './frontier-scenario'
import {writeFile} from 'node:fs/promises'
import {strict as assert} from 'node:assert'
const samples=[]
for(const doorLimit of [4,3,2,1]){
  const game=district(256,1000,false),s=game.crew,sc=scenario(game,true)
  s.coordinated=true; s.doorLimit=doorLimit
  s.onSample=sc.sample
  for(let i=0;i<7213;i++)game.simulation.advance(.05)
  const {seed,ticks,initial,deliveries,retries,buildings,gateTicks,balanceErrors,populationErrors,placement}=sc.summary()
  assert.equal(balanceErrors+populationErrors,0)
    const sample={doorLimit,seed,ticks,initial,forest:52,deliveries,retries,buildings,gateTicks,ratio:retries/deliveries,causes:s.retriesByCause,placement,balanceErrors,populationErrors}
  console.log(sample)
  samples.push(sample)
  s.destroy()
}
await writeFile('docs/freight12.json',JSON.stringify(samples,null,2)+'\n')
