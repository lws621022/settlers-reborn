import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
import {encounter} from '../src/simulation/skirmish/match'
import {defaults} from '../src/simulation/skirmish/settings'
import {capture,snapshot} from '../src/save/snapshot'
import {restore} from '../src/save/restore'
import {seal,decode,serialize} from '../src/save/codec'
import {digest} from '../src/save/checksum'
const game=encounter({...defaults(),auto:true})
const rows=[]
for(const tick of [0,6200,20100,31000,35000]){
  while(game.crew.tick<tick)game.simulation.advance(.05)
  console.log('Save',tick)
  const file=await seal(snapshot(game,{slot:'manual',name:'雙城'}))
  const old=await decode(serialize(file))
  const copy=restore(old.state)
  for(const n of [0,1,100,1000,...(tick===6200?[10000]:[])]){
    while(game.crew.tick<tick+n){
      game.simulation.advance(.05)
      copy.simulation.advance(.05)
    }
    const lhs=capture(game),rhs=capture(copy)
    const a=await digest(lhs),b=await digest(rhs)
    console.log(tick,n,a===b)
    if(a!==b){
      writeFileSync('tmp/original.json',JSON.stringify(lhs))
      writeFileSync('tmp/reload.json',JSON.stringify(rhs))
    }
    assert.equal(a,b)
    rows.push({tick,n,a,b})
  }
  copy.crew.destroy()
}
game.crew.destroy()
writeFileSync('docs/skirmish-replay.json',JSON.stringify(rows,null,2)+'\n')
