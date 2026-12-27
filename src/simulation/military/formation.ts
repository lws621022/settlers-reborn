import {distance,index,inBounds,offset,type Cell} from '../../world/hex'
import {disk} from '../territory/influence'
import type {WorkerSystem} from '../workers/system'
import {point} from './model'

export function available(s:WorkerSystem,p:Cell,used:Set<number>,own=0){
  const world=s.changes.world,k=index(world,p)
  return inBounds(world,p)&&!used.has(k)&&s.jobs.policy.canStand(p)&&!s.logistics?.entrance(p)&&
    !s.frontier?.clearance.held.has(k)&&!s.jobs.spots.has(k)&&
    (s.traffic.free(p)||s.traffic.occupants.get(k)?.id===own)
}
export function spot(s:WorkerSystem,center:Cell,radius:number,used=new Set<number>(),own=0,near=center){
  const {world}=s.changes
  if(near===center&&available(s,center,used,own)){
    used.add(index(world,center))
    return point(center)
  }
  let best:Cell|undefined,score=Infinity
  disk(world,center,radius,k=>{
    const p=world.tiles[k],d=distance(near,p)
    if(d<score&&available(s,p,used,own)){score=d;best=point(p)}
  })
  if(best)used.add(index(world,best))
  return best
}
export function formation(p:Cell,i:number,n:number,shape:'line'|'square'){
  const width=shape==='line'?n:Math.ceil(Math.sqrt(n)),row=Math.floor(i/width)-Math.floor((Math.ceil(n/width)-1)/2)
  return offset(p,[i%width-Math.floor(width/2)-Math.floor(row/2),row])
}
