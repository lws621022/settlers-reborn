import {encounter} from '../src/simulation/skirmish/match'
import {defaults} from '../src/simulation/skirmish/settings'
import {inspectBasin} from '../src/simulation/skirmish/map'
import {strict as assert} from 'node:assert'
import {writeFileSync} from 'node:fs'
const g=encounter({...defaults(),equal:true}),players=g.crew.match!.players
const result=players.map(s=>({access:inspectBasin(s),population:s.residents,inventory:s.logistics!.ledger.initial}))
assert.deepEqual(result[0],result[1])
for(const s of players)s.logistics!.construction.place('mill',{col:s.hall.col+3,row:s.hall.row})
for(let t=0;t<5200;t++)g.simulation.advance(.05)
const economy=players.map(s=>{
  const l=s.logistics!
  l.ledger.verify();l.shipping.audit();l.population!.verify()
  return {wood:l.ledger.extracted.log,stone:l.ledger.extracted.stone,planks:l.ledger.processed.plank,deliveries:l.shipping.completed,
    completed:l.construction.completed,errors:l.ledger.errors+l.population!.errors}
})
console.log(result,economy)
assert(economy.every(e=>e.wood&&e.stone&&e.completed&&e.planks))
writeFileSync('docs/equal-start12.json',JSON.stringify({seed:808,tick:5200,result,economy},null,2)+'\n')
