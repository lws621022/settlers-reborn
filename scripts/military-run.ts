import {trial,drill,site} from '../src/simulation/military/trial'
import {industryOrders} from './industry-scenario'
import {writeFileSync} from 'node:fs'
import cfg from '../src/data/military.json'

const quick=process.argv.includes('--quick'),long=process.argv.includes('--long')
const game=trial(quick?'quick':'trial'),{crew:s,simulation}=game,m=s.military!,d=m.data,l=s.logistics!,pop=l.population!
const rows:object[]=[]
const start=performance.now(),date=new Date().toISOString()
let launched=0
const ticks=long?36000:quick?12000:55000
for(let i=0;i<ticks;i++){
 if(quick)drill(s)
 else{
   if(!s.frontier!.clearance.plans.length&&!l.ledger.processed.bow)industryOrders(game)
   if(i%40===1&&l.ledger.processed.bow){
     const b=simulation.world.buildings.find(b=>b.kind==='barracks')
     if(!b)site(s,'barracks',70,64)
     else if(!b.stage&&!d.serial){
       pop.target('porter',10)
       for(const role of ['swordsman','archer','archer'] as const)m.command({type:'train',site:b.id,role})
     }
   }
 }
 const army=d.units.filter(u=>u.owner===1)
 if(i>d.begin-370&&i%100===0&&army.length>launched){
   m.command({type:'march',ids:army.map(u=>u.id),cell:cfg.objective,formation:'square',action:'advance',target:0})
   launched=army.length
 }
 simulation.advance(.05)
 if(s.tick%1000===0){
   l.ledger.verify();pop.verify();l.shipping.audit()
   const row={tick:s.tick,ms:Math.round(performance.now()-start),population:s.residents,general:pop.counts().general,sites:l.construction.sites.size,
    completed:l.construction.completed,delivered:l.ledger.delivered.sword+l.ledger.delivered.bow,
    iron:l.ledger.processed.iron,swords:l.ledger.processed.sword,bows:l.ledger.processed.bow,queue:d.queue.length,trained:{...d.trained},
    soldiers:army.length,hits:d.hits,deaths:d.fallen.length,owner:d.posts[0].owner,hold:d.hold,winner:d.winner,
    errors:pop.errors+l.ledger.errors}
   rows.push(row)
   console.log(JSON.stringify(row))
 }
 if(long&&s.tick%10===0)await new Promise(resolve=>setTimeout(resolve,Math.max(0,s.tick*50-(performance.now()-start))))
}
const file=long?'military-long':quick?'military-drill':'military-economy'
writeFileSync('docs/'+file+'.json',JSON.stringify({date,quick,ticks,ms:performance.now()-start,seed:808,rows},null,2)+'\n')
