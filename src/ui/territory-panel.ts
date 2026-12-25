import './territory.css'
import type { MapSession } from '../session'
import { byId,notify } from './hud'
import type { Cell, Point } from '../world/hex'
import defs from '../data/buildings.json'

export class TerritoryPanel {
  private panel=byId('frontier-panel')
  private choosing=false
  private elapsed=0
  private last=''
  private get system(){return this.session().crew.frontier}
  constructor(private session:()=>MapSession){
    const act=(id:string,fn:()=>void)=>{byId(id).onclick=fn}
    act('frontier',()=>this.toggle(this.panel.hidden))
    act('close-frontier',()=>this.toggle(false))
    for(const id of ['build','stock','workers','economy','menu','paths','help'])byId(id).addEventListener('click',()=>this.toggle(false))
    act('recruit-explorer',()=>{
      const pop=this.session().crew.logistics?.population
      if(!pop)return
      if(!pop.counts().general){notify('需要待命的一般居民');return}
      pop.target('explorer',pop.counts().explorer+1)
      notify('已排入探險員轉職')
    })
    act('explore-target',()=>{
      this.choosing=true
      this.panel.hidden=true
      byId('explore-prompt').hidden=false
      byId('world').focus()
    })
    act('stop-target',()=>this.toggle(true))
    for(const type of ['auto','stop','home'] as const)act('explore-'+type,()=>{
      this.system?.exploration.command({type})
      notify(type==='home'?'已下令返回城鎮':type==='stop'?'已排入停止指令':'已排入自動探索')
    })
    act('show-claims',()=>byId('border').click())
    act('show-sight',()=>{
      const f=this.session().fog
      if(f)f.outline=!f.outline
      this.elapsed=500
    })
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&(this.choosing||!this.panel.hidden))this.toggle(false)
    })
  }
  reset(){this.toggle(false);this.last=''}
  private toggle(open:boolean){
    this.choosing=false
    byId('explore-prompt').hidden=true
    if(open){
      if(!this.system){notify('本局沒有探索指令');return}
      for(const id of ['close-build','close-crew','close-paths','close-stock','close-economy']){
        const el=document.getElementById(id)
        if(el?.getClientRects().length)el.click()
      }
    }
    this.panel.hidden=!open
    byId('frontier').setAttribute('aria-expanded',String(open))
    this.elapsed=500
  }
  pick(point:Point){
    if(!this.choosing)return false
    const cell=this.session().map.pick(point)
    this.system?.exploration.command({type:'target',cell})
    this.toggle(true)
    notify('探索目標已排入 · '+cell.col+', '+cell.row)
    return true
  }
  private focus(cell:Cell){
    const s=this.session(),p=s.map.center(cell)
    s.camera.move(p.x,p.y-35)
    if(innerWidth<780)this.toggle(false)
  }
  update(ms:number){
    const f=this.system
    if(!f||this.panel.hidden||(this.elapsed+=ms)<180)return
    this.elapsed=0
    const {vision:v,exploration:e,s}=f, team=s.workers.filter(w=>w.profession==='explorer')
    const seen=(100*v.explored/v.world.tiles.length).toFixed(1)
    byId('frontier-stats').textContent=f.owned.size+' 格領土　'+f.sources.size+' 座哨站\n'+seen+'% 已探索　'+v.visible+' 格可見'
    byId('survey-count').textContent='探險員 '+team.length+' 人 · 待完成 '+e.goals.length+' · 已完成 '+e.completed
    byId('scout-progress').style.width=seen+'%'
    byId('frontier-mode').textContent=(v.fog?'戰爭迷霧':'完整視野')+(e.auto?'　自動探索中':'')+(e.failed?'　未抵達 '+e.failed:'')
    byId('show-claims').setAttribute('aria-pressed',byId('border').getAttribute('aria-pressed')??'false')
    byId('show-sight').setAttribute('aria-pressed',String(this.session().fog?.outline??false))
    byId<HTMLButtonElement>('show-sight').disabled=!v.fog
    byId<HTMLButtonElement>('explore-auto').disabled=!v.fog
    const rows:[string,Cell][]=[]
    for(const w of team){
      const task=s.jobs.all.get(w.jobId??0)?.task
      const goal=e.goals.find(g=>g.job&&g.job===w.jobId)
      const label=goal?(w.state==='Working'?'觀察':'探索')+' '+goal.cell.col+', '+goal.cell.row
        :task?.kind==='return'?'返城':w.jobId?'移動':'待命'
      rows.push(['探險員 '+w.id+' · '+label,w.cell])
    }
    for(const g of e.goals)if(!g.job)rows.push(['等待探索 · '+g.cell.col+', '+g.cell.row,g.cell])
    for(const src of f.sources.values()){
      const b=s.logistics!.construction.sites.get(src.id)!.building
      rows.push(['拓荒哨站 '+src.id+' · 半徑 '+src.reach+' 格',b])
    }
    for(const p of f.clearance.plans)rows.push([defs[p.kind].name+' · 等待清場',p.center])
    const key=rows.map(([a,p])=>a+'/'+p.col+'/'+p.row).join('|')
    if(key!==this.last||!key){
      this.last=key
      const list=byId('scout-list')
      list.replaceChildren(...rows.map(([name,p])=>{
        const b=document.createElement('button');b.textContent=name;b.onclick=()=>this.focus(p);return b
      }))
      for(const p of f.clearance.plans){
        const cancel=document.createElement('button')
        cancel.textContent='取消清場 · '+defs[p.kind].name+' '+p.center.col+', '+p.center.row
        cancel.onclick=()=>{f.clearance.cancel(p.center);cancel.disabled=true}
        list.append(cancel)
      }
      if(!rows.length)list.textContent='從一般居民招募，或直接指定探索目標。'
    }
  }
}
