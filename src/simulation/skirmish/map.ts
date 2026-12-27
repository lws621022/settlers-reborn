import {hallColumn,hallId} from './identity'
import cfg from '../../data/skirmish.json'
import {generateWorld} from '../../world/generate'
import {slopeAt} from '../../world/terrain'
import {index,distance,neighbors,type Cell} from '../../world/hex'
import type {World} from '../../world/model'
import type {WorkerSystem} from '../workers/system'
import {field} from '../../core/random'

// Translated odd-r basins preserve row parity, six-way costs and resource iteration order.
// The wild land beyond both markets varies with the seed.
export function basinMap(seed:number,size:number,swap:boolean){
  if(!cfg.sizes.includes(size))throw Error('無效的遭遇戰尺寸')
  const base=generateWorld(seed,3),basin=generateWorld(808,3)
  const y=size/2,spacing=hallColumn(size,false)-y
  const world:World={width:size,height:size,seed,generatorVersion:cfg.version,tiles:[],buildings:[],
    barriers:new Set(),goods:new Map(),resources:new Map()}
  const objective={col:y,row:y}
  world.barriers.add(index(world,objective))
  for(const owner of [1,2]){
    const x=hallColumn(size,(owner===1)!==swap)
    const translate=(p:Cell)=>({col:p.col+x-64,row:p.row+y-64})
    const hall=basin.buildings[0]
    world.buildings.push({...translate(hall),id:hallId(owner),owner,kind:'hall',
      footprint:hall.footprint.map(translate),entrances:hall.entrances.map(translate)})
  }
  for(let row=0;row<size;row++)for(let col=0;col<size;col++){
    const p={col,row},hall=world.buildings.find(b=>b.col<y=== (col<y))!
    const dx=col-hall.col,dy=row-y,d=distance(p,hall)
    const local=d<=20
    const source=local?basin:base
    const k=local?index(basin,{col:dx+64,row:dy+64}):index(base,{col:Math.abs(dx+64)%128,row:Math.abs(dy+64)%128})
    const v=source.tiles[k],t={...v,...p,owner:local&&v.owner?hall.owner:null}
    const id=world.tiles.push(t)-1
    const path=Math.abs(dy)<=3&&Math.abs(dx)>=10&&(d<=20||Math.abs(col-y)<spacing)
    if(path){
      t.terrain='grass';t.elevation=t.height=2.8
    }else if(!local&&Math.abs(col-y)<spacing-15&&Math.abs(dy)<19){
      const valley=field(seed+55,col,row,6)
      t.terrain=valley<.26?'forest':'grass'
      t.elevation=t.height=2.8+valley*.7
    }
    const r=source.resources.get(k)
    if(!path&&r&&t.terrain!=='water')world.resources.set(id,{...r,...p,id})
    // A stone outcrop near each quarry, with a clear approach from the market.
    if(dx===-7&&dy===-7)world.resources.set(id,{...p,id,kind:'stone',amount:110})
  }
  for(const t of world.tiles)t.slope=slopeAt(world,t)
  return world
}
export function inspectBasin(s:WorkerSystem){
  const w=s.changes.world,h=s.hall,policy=s.jobs.policy
  const central={col:w.width/2,row:w.height/2}
  const cells=new Set(h.entrances.filter(p=>policy.canStand(p)).map(p=>index(w,p)))
  for(const i of cells){
    const p=w.tiles[i]
    if(distance(h,p)>w.width/4+14)continue
    for(const q of neighbors(w,p))if(!cells.has(index(w,q))&&Number.isFinite(policy.cost(p,q)))cells.add(index(w,q))
  }
  const access=(p:Cell)=>neighbors(w,p).some(a=>cells.has(index(w,a)))
  const result={wood:0,stone:0,plots:0,ore:0,route:access(central)}
  for(const k of s.frontier!.owned){
    const r=w.resources.get(k)
    if(r&&r.kind!=='ore'&&access(r))result[r.kind==='tree'?'wood':'stone']+=r.amount
    if(!r&&cells.has(k)&&w.tiles[k].terrain==='grass')result.plots++
  }
  const kinds=new Set(s.logistics!.industry.state.nodes.filter(n=>n.kind!=='fish'&&w.tiles[n.id].owner===s.owner&&
    [...cells].some(k=>distance(w.tiles[k],n)<=n.radius&&w.tiles[k].owner===s.owner)).map(d=>d.kind))
  result.ore=kinds.size
  if(!result.route||!result.wood||!result.stone||result.plots<30||result.ore!==3||s.residents!==cfg.population)
    throw Error('遭遇戰資源或道路不足 '+JSON.stringify(result))
  return result
}
