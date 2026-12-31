import {mkdirSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {encounter} from '../src/simulation/skirmish/match'
import {defaults} from '../src/simulation/skirmish/settings'
import {seal,serialize} from '../src/save/codec'
import {snapshot} from '../src/save/snapshot'
import {restore} from '../src/save/restore'
import {project} from '../src/view/projection'
import {index} from '../src/world/hex'

// These are disposable game states for the browser capture, never included in the release.
mkdirSync('tmp',{recursive:true})
for(const auto of [true,false]){
  const game=encounter({...defaults(),auto}),s=game.crew,m=s.match!,d=s.military!.data
  async function photo(id:string,home=false){
    const p=home?s.hall:m.objective
    const center=project(s.changes.world.tiles[index(s.changes.world,p)])
    game.simulation.speed=0
    const file=await seal(snapshot(game,{slot:'manual',name:'河谷 '+id},{
      x:center.x,y:center.y-24,zoom:home?.83:1.4,borders:true,grid:false
    }))
    const check=restore(file.state)
    assert.equal(check.crew.tick,s.tick);check.crew.destroy()
    writeFileSync('tmp/duel-'+id+'.settlers.json',serialize(file))
    console.log(id,s.tick,d.winner,d.hits,d.units.length)
    game.simulation.speed=1
  }
  while(!m.outcomeTick&&s.tick<42000){
    game.simulation.advance(.05)
    if(auto&&s.tick===24200)await photo('town',true)
    if(auto&&m.firstContact&&s.tick===m.firstContact+48)await photo('battle')
  }
  assert(d.winner)
  if(!auto){
    assert(!m.minds[0].state.cycles&&d.winner===2)
    assert(!d.units.length&&m.players[1].military!.data.units.length)
  }
  await photo(d.winner===1?'victory':'defeat')
  s.destroy()
}
