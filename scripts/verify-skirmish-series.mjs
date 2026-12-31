import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

const data = name => JSON.parse(readFileSync(new URL('../docs/'+name+'.json',import.meta.url),'utf8'))
const seeds = [808,1024,240618,711,2819,567,1931,1704,3255,4711]
const main = data('skirmish-final-series'), cross = data('skirmish-cross-series')
assert.deepEqual(main.host.balance,cross.host.balance)
assert.deepEqual(main.host.balance,JSON.parse(readFileSync(new URL('../src/data/skirmish.json',import.meta.url),'utf8')).teams)
for(const group of [main,cross]){
  assert.equal(group.results.length,2*seeds.length)
  for(const seed of seeds){
    const pair=group.results.filter(g=>g.options.seed===seed)
    assert.equal(pair.length,2)
    assert.notEqual(pair[0].options.swap,pair[1].options.swap)
    assert.deepEqual(pair[0].options.nations,[...pair[1].options.nations].reverse())
  }
}
for(const a of main.results){
  const b=cross.results.find(g=>g.options.seed===a.options.seed&&g.options.swap===a.options.swap)
  assert.deepEqual(b.options.nations,[...a.options.nations].reverse())
  assert.deepEqual(b.options.levels,['normal','normal'])
}
const games=[...main.results,...cross.results]
for(const g of games){
  const last=g.samples.at(-1)
  assert(g.options.auto&&g.firstContact>0&&g.firstContact<g.outcomeTick)
  assert(g.winner===1||g.winner===2)
  assert.equal(last.winner,g.winner)
  assert.equal(last.tick,g.outcomeTick)
  assert.equal(g.first.length,2)
  for(const f of g.first){
    assert(f.foundation>0&&f.foundation<f.building&&f.building<f.weapon&&f.weapon<f.recruit&&f.recruit<f.attack)
    if(f.replacement)assert(f.loss>0&&f.replacement>f.loss)
  }
  assert(g.basins.every(b=>b.route&&b.wood&&b.stone&&b.ore===3))
  for(const row of g.samples)for(const s of row.sides)assert.equal(s.populationErrors+s.assetErrors,0)
  for(const s of last.sides){
    assert(s.logs&&s.stone&&s.bread&&s.meat&&s.iron&&s.swords&&s.bows&&s.trained.sword&&s.trained.bow)
    assert.equal(s.pop,20+s.added-s.deaths)
    assert.equal(s.active,s.trained.bow+s.trained.sword-s.deaths)
    assert(s.deliveries>0&&s.buildings>0)
  }
}
for(const list of [games,games.filter(g=>g.options.levels[0]===g.options.levels[1])]){
  const count=fn=>list.filter(fn).length
  const west=count(g=>g.winner===(g.options.swap?2:1)),first=count(g=>g.winner===1)
  const amber=count(g=>g.options.nations[g.winner-1]==='amber')
  const replacements=count(g=>g.first.some(f=>f.replacement))
  for(const n of [west,first,amber,replacements])assert(n>0)
  for(const n of [west,first,amber])assert(n<list.length)
  console.log({games:list.length,first,west,amber,replacements})
}
for(const name of ['skirmish-long','skirmish-muster-long','skirmish-final-full']){
  const {result:g}=data(name)
  if(name!=='skirmish-final-full')assert(g.ms>=1800000)
  assert.equal(g.ticks,72000)
  assert.equal(g.samples.length,36)
  for(const row of g.samples)for(const s of row.sides)assert.equal(s.populationErrors+s.assetErrors,0)
}
for(const [suffix,bows,winner] of [['',2,2],['-six',5,1]]){
  const match=data('v012-military-economy'+suffix)
  assert.equal(match.seed,808)
  const end=match.rows.at(-1)
  assert.deepEqual(end.trained,{sword:1,bow:bows})
  assert.equal(end.errors,0)
  assert.equal(end.winner,winner)
}
