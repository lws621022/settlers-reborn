import { distance, inBounds, index, neighbors, offset, type Cell, type Size } from '../../world/hex'
import type { World, Building } from '../../world/model'
import defs from '../../data/buildings.json'
import config from '../../data/territory.json'

export function disk(world:Size, center:Cell, radius:number, visit:(id:number)=>void) {
  for(let y=-radius;y<=radius;y++) for(let x=Math.max(-radius,-radius-y);x<=Math.min(radius,radius-y);x++){
    const p=offset(center,[x,y])
    if(inBounds(world,p)) visit(index(world,p))
  }
}

export const radius=defs.expansionOutpost.territory
export interface Source { id:number; reach:number; next:number; cells:number[] }

export function influence(world:World, b:Building, reach:number) {
  const found=new Set([index(world,b)]), queue:Cell[]=[b]
  for (const p of queue) for(const q of neighbors(world,p)) {
    const k=index(world,q), t=world.tiles[k]
    if(found.has(k)||distance(b,q)>reach||t.terrain==='water'||(t.owner!==null&&t.owner!==b.owner))continue
    found.add(k)
    queue.push(q)
  }
  return [...found]
}

// Reachability is evaluated against the remaining claims, never against the removed source.
export function connected(world:World, ids:Set<number>,owner=1){
  const hall=world.buildings.find(b=>b.owner===owner&&b.kind==='hall')!, first=index(world,hall)
  const seen=new Set<number>()
  if(!ids.has(first))return seen
  seen.add(first)
  for(const id of seen)for(const p of neighbors(world,world.tiles[id])){
    const k=index(world,p)
    if(ids.has(k)&&world.tiles[k].terrain!=='water')seen.add(k)
  }
  return seen
}

export function edge(world:World, p:Cell, claims:Set<number>){
  let open=false
  disk(world,p,config.edgeDepth,id=>{
    const t=world.tiles[id]
    if(t.terrain!=='water'&&!claims.has(id)&&t.owner===null)open=true
  })
  return open
}
