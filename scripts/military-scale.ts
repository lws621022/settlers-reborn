import cfg from '../src/data/military.json'
import {trial,site,deploy} from '../src/simulation/military/trial'
import {snapshot} from '../src/save/snapshot'
import {seal,serialize} from '../src/save/codec'
import {writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'

// Warm-up uses ordinary builders and porters. Only the scenario supply and the red roster are configured.
for(const [civilians,troops] of [[20,10],[100,50],[300,100],[500,200],[800,200]]){
 if(process.argv.includes('--largest')&&civilians!==800)continue
 const n=troops/2,game=trial('scale',civilians+n),{crew:s}=game,m=s.military!,d=m.data,l=s.logistics!
 const schools=Math.ceil(n/20)
 for(const [k,v] of Object.entries({log:schools*6,stone:schools*8,plank:schools*8,sword:n/2+1,bow:n/2+1})){
   const mat=k as keyof typeof cfg.quick
   const amount=Math.ceil(v)
   l.stores[0].stock[mat]+=amount;l.ledger.initial[mat]+=amount
 }
 while(s.tick<65000&&m.units.size<n){
   if(s.tick%40===0){
     const built=game.simulation.world.buildings.filter(b=>b.kind==='barracks')
     if(built.length<schools&&!s.frontier!.clearance.plans.length)
       site(s,'barracks',67+4*(built.length%2),62+Math.floor(built.length/2)*4)
     if(built.length===schools&&built.every(b=>!b.stage)&&!d.serial){
       for(const b of built)m.command({type:"rally",site:b.id,cell:{col:80,row:65}})
       for(let i=0;i<n;i++)m.command({type:'train',site:built[i%schools].id,role:i%2?'archer':'swordsman'})
     }
   }
   game.simulation.advance(.05)
   if(s.tick%5000===0)console.log(civilians,s.tick,l.construction.completed,m.units.size,d.queue.length)
 }
 const blue=d.units.slice(),red=[]
 for(let i=0;i<n;i++){
   const u=deploy(m,i%2?'archer':'swordsman')
   if(u)red.push(u)
 }
 m.red.update(s)
 d.begin=s.tick
 console.log({civilians,troops,actual:s.workers.length,blue:blue.length,red:red.length})
 const flank=()=>new Set(d.units.filter(u=>u.target).map(u=>u.id))
 for(const side of [red,blue])m.march(side,'advance',cfg.objective,'square',0)
 for(let i=0;i<1300&&!flank().size;i++)game.simulation.advance(.05)
 l.ledger.verify();l.population!.verify()
 writeFileSync('tmp/scale-'+civilians+'.json',serialize(await seal(snapshot(game,{name:'壓力測試',slot:'manual'}))))
 assert.equal(blue.length,n)
 assert.equal(red.length,n)
}
