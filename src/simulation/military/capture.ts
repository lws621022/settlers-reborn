import cfg from '../../data/military.json'
import {distance} from '../../world/hex'
import {disk} from '../territory/influence'
import type {MilitarySystem} from './system'
import {point,type Post} from './model'
export const central=900001,redoubt=900002
export function control(m:MilitarySystem){
  const field=m.s.frontier?.control
  if(!field)return
  field.clear()
  if(m.rival)m.rival.s.frontier!.control.clear()
  for(const p of m.data.posts)if(p.owner)disk(m.s.changes.world,p.cell,cfg[p.kind].control,k=>{
    if(m.s.changes.world.tiles[k].terrain!=='water')field.set(k,(field.get(k)??p.owner)===p.owner?p.owner:0)
  })
  if(m.rival)for(const [id,v] of field)m.rival.s.frontier!.control.set(id,v)
}
export function addPost(m:MilitarySystem,p:Pick<Post,'id'|'kind'|'owner'>,cell:Post['cell'],fixed=false){
  m.data.posts.push({id:p.id,owner:p.owner,kind:p.kind,cell:point(cell),hp:cfg[p.kind].hp,captor:0,progress:0,contested:false,fixed})
  control(m)
}
export function occupy(m:MilitarySystem){
  const {data:d,s}=m
  for(const p of d.posts){
    let side=0
    p.contested=false
    for(const u of m.field){
      const w=m.soldier(u.id)!
      if(!u.wave&&(u.inside&&u.station===p.id||distance(w.cell,p.cell)<=cfg.radius)){
        if(side&&side!==u.owner){p.contested=true;break}
        side=u.owner
      }
    }
    if(p.contested)continue
    if(!side||side===p.owner){
      p.progress=p.captor=0
      if(side&&p.hp<cfg[p.kind].hp)p.hp++
    }else{
      if(p.captor!==side){p.captor=side;p.progress=0}
      if(p.owner&&p.hp>0)p.hp--
      else if(++p.progress>=cfg.capture){
        if(s.match)s.match.postsChanged=true
        p.owner=side;p.hp=cfg[p.kind].hp;p.progress=p.captor=0
        for(const u of m.field)if(u.station===p.id){u.inside=false;u.station=0;u.action='advance'}
        if(p.id===central&&!d.winner)d.hold=0
        control(m)
      }
    }
    if(p.id===central&&!d.winner&&p.owner&&!p.captor&&s.tick>=d.begin&&++d.hold>=cfg.hold)d.winner=p.owner
  }
}
