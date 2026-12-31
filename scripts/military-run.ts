import {distance} from '../src/world/hex'
import {trial,drill,site} from '../src/simulation/military/trial'
import {industryOrders} from './industry-scenario'
import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import cfg from '../src/data/military.json'

const six=process.argv.includes('--six')
const supply=process.argv.includes('--supply')
const replay=process.argv.includes('--replay-long')
const quick=process.argv.includes('--quick'),long=process.argv.includes('--long')
const game=trial(quick?'quick':'trial'),{crew:s,simulation}=game,m=s.military!,d=m.data,l=s.logistics!,pop=l.population!
const rows:object[]=[]
const production:object[]=[]
const start=performance.now(),date=new Date().toISOString()
let launched=0
const rate=long&&!quick?4:1
const ticks=supply||replay?144000:long?36000*rate:quick?12000:55000
for(let i=0;i<ticks;i++){
 if(quick)drill(s)
 else{
   if(!s.frontier!.clearance.plans.length&&!l.ledger.processed.bow)industryOrders(game)
   if(i%40===1&&l.ledger.processed.bow){
     const b=simulation.world.buildings.find(b=>b.kind==='barracks')
     if(!b)site(s,'barracks',70,64)
     else if(!b.stage&&!d.serial){
       pop.target('porter',10)
       for(const role of ['swordsman','archer','archer',...Array<'archer'>(six?3:0).fill('archer')] as const)m.command({type:'train',site:b.id,role})
     }
   }
 }
 // Finite stores need expansion. Issue only ordinary player commands.
 if(supply&&s.tick>=26000&&s.tick%200===0){
   if(s.tick===26000){pop.target('forester',1);pop.target('quarrier',0)}
   const c=l.construction
   if(l.stores.reduce((n,p)=>n+p.available,0)<240&&c.completed===c.sites.size&&!s.frontier!.clearance.plans.length){
     const center=simulation.world.buildings[0]
     const cell=simulation.world.tiles.filter(t=>t.owner===1)
       .sort((a,b)=>distance(a,center)-distance(b,center)).find(v=>!c.preview('depot',v).reason)
     if(cell)c.place('depot',cell)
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
   production.push({tick:s.tick,recipes:Object.fromEntries([...l.ledger.cycles].map(([k,line])=>[k,line.count])),
     log:l.ledger.extracted.log,stone:l.ledger.extracted.stone,shipments:l.shipping.completed,
     stock:l.stores.map(p=>({id:p.id,space:p.available})),general:pop.counts().general})
   console.log(JSON.stringify(row))
 }
 if(long&&s.tick%10===0)await new Promise(resolve=>setTimeout(resolve,Math.max(0,s.tick*50/rate-(performance.now()-start))))
}
assert.equal(pop.errors+l.ledger.errors,0)
assert(d.hits&&d.trained.sword&&d.trained.bow&&d.winner)
if(!quick)assert(l.ledger.processed.sword&&l.ledger.processed.bow&&l.ledger.processed.iron)
if(supply){
 writeFileSync('docs/v012-military-supply.json',JSON.stringify({date,ticks,seed:808,ms:performance.now()-start,rows,production},null,2)+'\n')
 const periods=production as {tick:number,shipments:number,recipes:Record<string,number>}[]
 for(let n=24;n<=144;n+=24){
   const cur=periods[n-1],past=periods[n-25]
   assert(cur.shipments>(past?.shipments??0)&&cur.recipes.bake>(past?.recipes.bake??0),'交付或烘焙中斷 '+cur.tick)
 }
}else if(replay){
 const raw=JSON.parse(readFileSync('docs/military-normal-long.json','utf8'))
 assert(raw.ms>=1800000&&raw.ticks===ticks&&raw.rate===4&&!raw.quick)
 const strip=(v:object)=>Object.fromEntries(Object.entries(v).filter(([k])=>k!=='ms'))
 assert.deepEqual(rows.map(strip),raw.rows.map(strip))
 writeFileSync('docs/v012-military-production.json',JSON.stringify({seed:808,verified:rows.length,production},null,2)+'\n')
}else{
const file=long&&!quick?'military-normal-long':long?'military-long':quick?'military-drill':'military-economy'
writeFileSync('docs/v012-'+file+(six?'-six':'')+'.json',JSON.stringify({date,quick,ticks,rate,ms:performance.now()-start,seed:808,rows},null,2)+'\n')
}
