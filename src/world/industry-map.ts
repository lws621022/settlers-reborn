import { index, neighbors, distance, type Cell } from './hex'
import type { DraftWorld } from './atlas'
import { WorldChanges } from './changes'
import type { BrushCell } from './editor'
import cfg from '../data/atlas.json'
import rules from '../data/industry.json'
import recipes from '../data/recipes.json'
import { validateMap } from './validate-map'

const ore={coal:recipes.digCoal.outputs.coal,ironOre:recipes.digIron.outputs.ironOre,goldOre:recipes.digGold.outputs.goldOre}
const labels={coal:'煤',ironOre:'鐵',goldOre:'金'}
const kinds=Object.keys(ore) as (keyof typeof ore)[]
export function surveyMap(w:DraftWorld,changes=new WorldChanges({...w})){
  const access=new Set<number>()
  const issues=validateMap(w,changes,access)
  const reachable=new Set<number>()
  const within=(t:Cell)=>{
    for(let row=Math.max(0,t.row-rules.mineRange);row<=Math.min(w.height-1,t.row+rules.mineRange);row++)
      for(let col=Math.max(0,t.col-rules.mineRange);col<=Math.min(w.width-1,t.col+rules.mineRange);col++){
        const id=index(w,{col,row}),p=w.tiles[id]
        if(access.has(id)&&distance(p,t)<=rules.mineRange&&['grass','forest','sand'].includes(p.terrain))return true
      }
    return false
  }
  let trees=0,stones=0
  for(const r of w.resources.values())if(r.kind==='tree')trees+=r.amount;else if(r.kind==='stone')stones+=r.amount
  const rows=['木 '+trees+' · 石 '+stones+' · 魚群 '+w.atlas.sites.filter(s=>s.kind==='fish').length]
  const missing: (keyof typeof ore)[]=[]
  for(const kind of kinds){
    const group=w.atlas.sites.filter(s=>s.kind===kind)
    const usable=group.filter(s=>s.capacity>=ore[kind]&&within(w.tiles[s.id]))
    for(const site of usable)reachable.add(site.id)
    rows.push(labels[kind]+'礦 '+usable.length+'/'+group.length)
    if(!usable.length){
      missing.push(kind)
      issues.push({level:'warning',message:labels[kind]+'礦缺少可達山腳或存量不足，可能中斷進階產業',cell:group.length?w.tiles[group[0].id]:w.atlas.starts[0]})
    }
  }
  return {issues,missing,access,reachable,rows}
}

// An optional, deterministic draft edit. Never reroll an existing seed or alter a historical map file.
export function completeMinerals(w:DraftWorld){
  const changes=new WorldChanges(w),{missing,access}=surveyMap(w,changes)
  if(!missing.length)return w
  const hall=w.atlas.starts[0],used=new Set(w.atlas.sites.map(d=>d.id)),patches=new Map<number,BrushCell>()
  const candidates=[...access].map(k=>w.tiles[k]).filter(t=>t.owner===1&&distance(t,hall)>=5&&distance(t,hall)<=10
    &&!used.has(index(w,t))&&!w.resources.has(index(w,t))&&w.atlas.starts.every(p=>distance(p,t)>4)
    &&neighbors(w,t).filter(q=>access.has(index(w,q))).length>=4)
  for(const kind of missing){
    const t=candidates.find(t=>[...patches.keys()].every(i=>distance(w.tiles[i],t)>=3))
    if(!t)throw Error('此設定缺少礦床空間，請更換種子或降低森林密度')
    const id=index(w,t)
    patches.set(id,{cover:'rock',owned:true,elevation:t.elevation,moisture:t.moisture,landmark:false,
      site:{id,kind,capacity:cfg.batches*ore[kind]}})
  }
  changes.editDraft(patches)
  const after=surveyMap(w,changes)
  if(after.missing.length||after.issues.some(i=>i.level==='error'))throw Error('三礦未能安全放置，請調整地圖設定')
  return w
}
