import './military.css'
import {SkirmishPanel} from './skirmish-panel'
import {encounter} from '../simulation/skirmish/match'
import type {Settings} from '../simulation/skirmish/settings'
import type {MapSession} from '../session'
import type {Game} from '../save/schema'
import {byId,notify} from './hud'
import {trial,drill} from '../simulation/military/trial'
import {central} from '../simulation/military/capture'
import {availableCitizen} from '../simulation/military/recruitment'
import {point,weapon,type Unit} from '../simulation/military/model'
import cfg from '../data/military.json'
import defs from '../data/buildings.json'
import {distance,type Cell,type Point} from '../world/hex'

type Tab='orders'|'training'|'posts'
type Mode=Unit['action']|'rally'
const text=(id:string,v:string)=>{const el=byId(id);if(el.textContent!==v)el.textContent=v}
const button=(id:string,fn:()=>void)=>byId(id).onclick=fn
const dialog=()=>byId<HTMLDialogElement>('resolution')
const select=(id:string)=>byId<HTMLSelectElement>(id)
const labels={Idle:'待命',Moving:'移動',Guarding:'防守',Patrolling:'巡邏',Pursuing:'追擊',Attacking:'攻擊',Cooldown:'整備',Retreating:'撤退',Garrisoned:'駐守'}

interface Access {current():MapSession;load(game:Game):void;freeze(value:boolean):void}
export class MilitaryPanel {
  private duel=new SkirmishPanel(options=>this.begin(options))
  private panel=byId('army-panel')
  private tab:Tab='orders'
  private shape:'line'|'square'='square'
  private mode?:Mode
  private drag?:Point
  private add=false
  private watched=false
  private elapsed=0
  private lastGroup=0
  private time=0
  private get game(){return this.access.current()}
  private get m(){return this.game.crew.military}
  private get selected(){return this.game.scene.workers.army.selection}
  private get army(){return this.m?.data.units.filter(u=>u.owner===1)??[]}
  private get active(){return !this.panel.hidden||!!this.mode}
  constructor(private access:Access){
    button('army',()=>this.active?this.close():this.open('orders'))
    button('army-close',()=>this.close())
    button('army-cancel',()=>this.open('orders'))
    button('trial-normal',()=>this.begin('trial'))
    button('trial-quick',()=>this.begin('quick'))
    button('objective',()=>this.locate(this.game.crew.match?.objective??cfg.objective))
    button('army-all',()=>{this.choose(this.army.map(u=>u.id));this.refresh()})
    button('army-locate',()=>this.focus())
    button('army-add',()=>{this.add=!this.add;byId('army-add').setAttribute('aria-pressed',String(this.add))})
    button('army-shape',()=>{this.shape=this.shape==='line'?'square':'line';text('army-shape',this.shape==='line'?'橫列':'方陣')})
    for(let n=1;n<=9;n++)select('squad-id').add(new Option('第 '+n+' 隊',String(n)))
    button('squad-set',()=>this.group(+select('squad-id').value,true))
    button('squad-get',()=>this.group(+select('squad-id').value,false))
    for(const el of this.panel.querySelectorAll<HTMLButtonElement>('[data-tab]'))el.onclick=()=>this.open(el.dataset.tab as Tab)
    for(const el of this.panel.querySelectorAll<HTMLButtonElement>('[data-march]'))el.onclick=()=>{
      const action=el.dataset.march as Unit['action']
      if(!this.selected.size){notify('請先選取我方士兵');return}
      if(['stop','guard','retreat','leave'].includes(action))this.send(action,this.game.simulation.world.buildings[0])
      else this.aim(action,el.textContent!)
    }
    select('school').onchange=()=>this.refresh()
    for(const role of ['swordsman','archer'] as const)button(role,()=>{
      const site=+select('school').value
      if(site)this.m?.command({type:'train',site,role})
    })
    button('rally',()=>this.aim('rally','設定集合點'))
    button('watch',()=>this.watch())
    button('war-menu',()=>{this.watch();byId('menu').click()})
    button('rematch',()=>this.begin(this.game.crew.match?.options??(this.m!.data.mode==='trial'?'trial':'quick'),true))
    dialog().oncancel=e=>{e.preventDefault();this.watch()}
    for(const id of ['frontier','build','paths','workers','stock','economy','menu','help'])byId(id).addEventListener('click',()=>this.close())
    window.addEventListener('keydown',e=>{
      if(document.querySelector('dialog[open]')||e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement||
        !this.m||this.game.scene.root.parent===null||document.querySelector('.hud')?.hasAttribute('hidden'))return
      if(e.key==='Escape')this.close()
      if(e.repeat||!this.army.length||!/^Digit[1-9]$/.test(e.code)||(!this.active&&!byId('placement').hidden))return
      const n=Number(e.code.slice(5))
      if(!this.active&&!this.m.data.groups[n].length)return
      e.preventDefault()
      this.open('orders');this.group(n,e.ctrlKey||e.metaKey)
    },true)
    this.pointer()
  }
  private async begin(mode:'trial'|'quick'|Settings,repeat=false){
    if(typeof mode==='string'&&!repeat&&!confirm('開始雙河邊境？未儲存的進度會遺失。'))return
    if(dialog().open)dialog().close()
    if(byId<HTMLDialogElement>('save-menu').open)byId('back-game').click()
    this.access.freeze(true)
    const loading=byId('loading')
    loading.hidden=false
    const previous=loading.innerHTML
    try{
      text('loading',typeof mode!=='string'?'雙城河谷 · 檢查道路、礦產與兩岸起點…':mode==='quick'?'雙河邊境 · 正在備料、建造及訓練…':'雙河邊境 · 開闢河谷…')
      await new Promise(requestAnimationFrame)
      if(typeof mode!=='string'){
        this.access.load(encounter(mode))
        notify('雙城河谷 · 先建造鋸木廠與住宅，再發展糧食及軍備')
        return
      }
      const g=trial(mode)
      if(mode==='quick'){
        let batch=performance.now()
        while(!drill(g.crew)&&g.crew.tick<15000){
          g.simulation.advance(.05)
          if(performance.now()-batch>40){
            text('loading','雙河邊境 · 已訓練 '+g.crew.military!.data.units.filter(u=>u.owner===1).length+' / 6')
            await new Promise(requestAnimationFrame);batch=performance.now()
          }
        }
        if(g.crew.tick>=15000)throw Error('訓練未能完成')
      }
      this.access.load(g)
      this.open(mode==='trial'?'training':'orders')
      if(mode==='quick'){this.choose(this.army.map(u=>u.id));this.focus()}
      notify(mode==='trial'?'準備期 40 分鐘 · 開採、冶煉並打造兵器':'先選「攻擊移動」，再點中央據點附近')
    }catch{notify('試煉初始化失敗，請重新開始')}
    finally{loading.innerHTML=previous;loading.hidden=true;this.access.freeze(false)}
  }
  private watch(){this.watched=true;dialog().close();this.access.freeze(false)}
  private locate(cell:Cell){
    const {camera,map}=this.game,p=map.center(cell)
    camera.move(p.x,p.y-32)
  }
  private focus(){
    const w=this.game.crew.person([...this.selected][0])
    if(w)this.locate(w.cell)
  }
  private group(slot:number,store:boolean){
    const ids=[...this.selected]
    if(store){
      this.m!.command({type:'group',slot,ids})
      notify('編隊 '+slot+' · 已排入 '+ids.length+' 人')
    }else{
      this.choose(this.m!.data.groups[slot])
      if(this.lastGroup===slot&&performance.now()-this.time<500)this.focus()
      this.lastGroup=slot;this.time=performance.now()
    }
    select('squad-id').value=String(slot)
    this.refresh()
  }
  private choose(ids:number[],more=false){
    if(!more)this.selected.clear()
    for(const id of ids)if(more&&this.selected.has(id))this.selected.delete(id);else this.selected.add(id)
    this.elapsed=250
  }
  private aim(mode:Mode,name:string){
    this.mode=mode
    this.panel.hidden=innerWidth<780
    byId('army-cancel').hidden=false
    text('army-cancel',name+' · 點選地圖目標　× 取消')
    byId('world').focus()
  }
  private send(action:Unit['action'],cell:Cell,target=0){
    this.m?.command({type:'march',action,cell:point(cell),formation:this.shape,target,ids:[...this.selected]})
    this.open('orders')
    text('army-hint',this.game.simulation.speed?'軍令已送出':'已排入軍令，恢復遊戲後執行')
  }
  private pointer(){
    const el=byId('world'),box=byId('army-box')
    const world=(e:PointerEvent|MouseEvent)=>this.game.camera.worldAt({x:e.clientX,y:e.clientY})
    el.addEventListener('pointerdown',e=>{
      const {camera,scene}=this.game
      if(e.button!==0||!this.m||(!this.active&&(!scene.workers.pick(world(e),camera.zoom,true)||
        ['placement','explore-prompt','path-panel','construction','economy-panel','crew-panel'].some(id=>document.getElementById(id)?.getClientRects().length))))return
      if(e.pointerType==='touch'&&!this.active&&!scene.workers.pick(world(e),camera.zoom,true))return
      if(!this.active)this.open('orders')
      e.stopImmediatePropagation();el.focus();el.setPointerCapture(e.pointerId)
      this.drag={x:e.clientX,y:e.clientY}
    },true)
    el.addEventListener('pointermove',e=>{
      if(!this.drag||this.mode)return
      const {x,y}=this.drag
      if(Math.hypot(e.clientX-x,e.clientY-y)<5)return
      box.hidden=false
      Object.assign(box.style,{left:Math.min(x,e.clientX)+'px',top:Math.min(y,e.clientY)+'px',width:Math.abs(x-e.clientX)+'px',height:Math.abs(y-e.clientY)+'px'})
    },true)
    el.addEventListener('pointercancel',()=>{this.drag=undefined;box.hidden=true})
    el.addEventListener('pointerup',e=>{
      if(!this.drag||!this.active)return
      e.stopImmediatePropagation()
      const start=this.game.camera.worldAt(this.drag),end=world(e)
      this.drag=undefined;box.hidden=true
      const {map,scene,camera,crew}=this.game,p=map.pick(end)
      const w=scene.workers.pick(end,camera.zoom,true)
      if(this.mode==='rally'){
        if(!this.m!.eye(1).live(p)||!crew.jobs.policy.canStand(p)){notify('請選擇可見的合法空地');return}
        this.m!.command({type:'rally',site:+select('school').value,cell:point(p)})
        this.open('training');return
      }
      if(this.mode){
        if(this.mode==='attack'&&w?.owner!==2){notify('請點選可見的敵軍');return}
        const post=this.m!.data.posts.find(b=>b.owner===1&&distance(b.cell,p)<=2)
        if(this.mode==='enter'&&!post){notify('請點選我方警戒塔或堡壘的基座');return}
        this.send(this.mode,p,this.mode==='enter'?post!.id:this.mode==='attack'?w!.id:0)
        return
      }
      if(Math.hypot(end.x-start.x,end.y-start.y)*camera.zoom<=5){
        if(w?.owner===1)this.choose([w.id],e.shiftKey||this.add)
        else this.choose([])
      }else this.choose(this.army.filter(u=>{
        const a=map.center(crew.person(u.id)!.cell)
        return (a.x-start.x)*(a.x-end.x)<=0&&(a.y-14-start.y)*(a.y-14-end.y)<=0
      }).map(u=>u.id),e.shiftKey||this.add)
      this.open('orders')
    },true)
    el.addEventListener('contextmenu',e=>{
      if(!this.active)return
      e.preventDefault()
      if(this.mode){this.open('orders');return}
      if(this.selected.size)this.send('move',this.game.map.pick(world(e)))
    })
  }
  private open(tab:Tab){
    if(!this.m){notify('此局未啟用軍事系統');return}
    if(!this.active)for(const id of ['close-frontier','close-build','close-crew','close-paths','close-stock','close-economy','stop-target','cancel-plan']){
      const b=document.getElementById(id)
      if(b?.getClientRects().length)b.click()
    }
    this.mode=undefined
    byId('army-cancel').hidden=true
    this.panel.hidden=false
    byId('army').setAttribute('aria-expanded','true')
    this.game.scene.workers.army.showControl=tab==="posts"
    this.tab=tab
    for(const el of this.panel.querySelectorAll<HTMLButtonElement>('[data-tab]')){
      byId('army-'+el.dataset.tab).hidden=el.dataset.tab!==tab
      el.setAttribute('aria-pressed',String(el.dataset.tab===tab))
    }
    this.refresh()
  }
  private close(){
    this.panel.hidden=true
    this.game.scene.workers.army.showControl=false
    this.selected.clear();this.mode=undefined;this.drag=undefined
    byId('army-box').hidden=byId('army-cancel').hidden=true
    byId('army').setAttribute('aria-expanded','false')
  }
  reset(){this.close();this.duel.reset(this.game.crew.match);this.watched=false;this.elapsed=500;this.add=false;byId('army-add').setAttribute('aria-pressed','false')}
  private refresh(){
    const m=this.m!,s=m.s,d=m.data,l=s.logistics!,army=this.army
    const swords=army.filter(u=>u.role==='swordsman').length
    text('regiment','軍事人口 '+army.length+'　劍士 '+swords+'　弓兵 '+(army.length-swords))
    text('army-hint','')
    const unit=m.units.get([...this.selected][0])
    const line=unit&&this.selected.size===1?' · '+cfg.units[unit.role].name+' #'+unit.id+' '+labels[unit.state]+' '+unit.hp+' HP':''
    text('squad','選取 '+this.selected.size+' 人'+line)
    if(this.tab==='training'){
      const count=s.workers.filter(w=>availableCitizen(m,w)).length
      const stock=(k:'sword'|'bow')=>l.stores.reduce((n,p)=>n+p.stock[k],0)
      text('army-stock','可招募 '+count+' 人　倉庫　劍 '+stock('sword')+'　弓 '+stock('bow'))
      const schools=s.changes.world.buildings.filter(b=>b.owner===s.owner&&b.kind==='barracks'&&!b.stage)
      const menu=select('school')
      if([...menu.options].map(a=>a.value).join()!==schools.map(b=>b.id).join()){
        menu.replaceChildren(...schools.map(b=>new Option('兵營 #'+b.id+'　'+b.col+' , '+b.row,String(b.id))))
      }
      for(const id of ['swordsman','archer','rally'])byId<HTMLButtonElement>(id).disabled=!schools.length
      menu.hidden=!schools.length
      const jobs=d.queue.filter(q=>q.site===+menu.value)
      const holder=byId('recruits')
      const key=jobs.map(q=>q.id+'-'+q.paused).join()
      if(holder.dataset.key!==key){
        holder.dataset.key=key
        holder.replaceChildren(...jobs.map(q=>{
          const row=document.createElement('div')
          row.innerHTML='<small></small><progress></progress>'
          for(const [type,name] of [['pause',q.paused?'繼續':'暫停'],['first','優先'],['cancel','取消']] as const){
            const b=document.createElement('button');b.textContent=name
            b.onclick=()=>this.m?.command({type,order:q.id});row.append(b)
          }
          return row
        }))
      }
      jobs.forEach((q,i)=>{
        const def=cfg.units[q.role],row=holder.children[i],bar=row.querySelector('progress')!
        const p=l.ports.find(p=>p.building.id===q.site&&p.port==='input')!,k=weapon(q.role)
        bar.max=def.training;bar.value=q.work
        row.querySelector('small')!.textContent=def.name+' · '+(q.paused?'暫停':!q.resident?'等待居民':
          !p.stock[k]?p.incoming(k)?'武器配送中':'缺少'+(k==='bow'?'弓':'劍'):q.work?'訓練中':'待到崗')+'　'+q.work+' / '+def.training
      })
      text('army-hint',schools.length?'每人需要一件對應武器。暫停保留預約。':'請先建造兵營。劍和弓由武器工坊製造。')
    }else if(this.tab==='posts'){
      const list=byId('army-posts'),posts=d.posts.filter(p=>m.eye(1).live(p.cell))
      const key=posts.map(p=>p.id+'-'+p.owner).join()
      if(list.dataset.key!==key){
        list.dataset.key=key
        list.replaceChildren(...posts.map(p=>{
          const row=document.createElement('div')
          row.innerHTML='<small></small><button>定位</button>'
          row.querySelector('button')!.onclick=()=>this.locate(p.cell)
          if(p.owner===1){
            const b=document.createElement('button');b.textContent='派選取部隊進駐'
            b.onclick=()=>this.send('enter',p.cell,p.id);row.append(b)
          }
          return row
        }))
      }
      posts.forEach((p,i)=>{
        const g=m.field.filter(u=>u.station===p.id&&m.eye(1).live(m.soldier(u.id)!.cell))
        list.children[i].querySelector('small')!.textContent=(p.id===central?'中央據點':defs[p.kind].name)+' · '+d.teams[p.owner].name+
         '　耐久 '+p.hp+' / '+cfg[p.kind].hp+'　駐軍 '+g.filter(u=>u.inside).length+' / '+defs[p.kind].military+
         (p.owner===1?'　預約 '+g.filter(u=>!u.inside).length:'')+(p.contested?'　爭奪中':p.progress?'　占領 '+Math.floor(p.progress*100/cfg.capture)+'%':'')
      })
      text('army-hint',posts.length?'軍事控制權與土地所有權分開計算。':'尚未發現警戒塔或堡壘。')
    }
  }
  update(ms:number){
    if((this.elapsed+=ms)<150)return
    this.elapsed=0
    const m=this.m
    byId('army').hidden=!m
    const p=m?.post(central)
    byId('objective').hidden=!p
    if(!m)return
    for(const id of this.selected)if(!m.units.has(id))this.selected.delete(id)
    if(!this.panel.hidden){this.refresh();this.duel.debug(m.s.match)}
    if(!p)return
    const d=m.data
    const clock=(ticks:number)=>{
      const seconds=Math.ceil(ticks/20)
      return m.s.match&&seconds>=60?Math.floor(seconds/60)+' 分 '+seconds%60+' 秒':seconds+' 秒'
    }
    const owner=p.owner===1?'我方':p.owner===2?'敵方':'中立'
    const status=d.begin===10000000?'備戰中':d.winner?d.winner===1?'已勝利':'已失守':d.begin>m.s.tick?'準備期 '+clock(d.begin-m.s.tick):
      p.contested?'爭奪中 · 暫停計時':p.captor?'易主中 · 暫停計時':owner+' · '+clock(cfg.hold-d.hold)
    text('objective','中央據點　'+status+'　›')
    if(d.winner&&!this.watched&&!document.querySelector('dialog[open]')&&d.mode!=='scale'){
      this.access.freeze(true)
      text('verdict',d.winner===1?'勝利':'失敗')
      text('conclusion',d.teams[d.winner].name+'持續控制中央據點 120 秒。')
      this.duel.report(m.s.match)
      dialog().showModal()
    }
  }
}
