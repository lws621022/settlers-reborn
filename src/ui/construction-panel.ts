import './construction.css'
import type { MapSession } from '../session'
import { byId, notify } from './hud'
import { plans, type Plan } from '../simulation/construction/placement'
import { materials, sum, type Stock } from '../simulation/logistics/inventory'
import type { Site } from '../simulation/construction/system'
import { disk } from '../simulation/territory/influence'
import type { Point } from '../world/hex'
import defs from '../data/buildings.json'
import rules from '../data/logistics.json'
import atlas from '../data/art.json'

const labels = { Planned: '已放置', Clearing: '整地中', WaitingMaterials: '等待材料', Ready: '備料完成',
  Building: '施工中', Completed: '已完工', Cancelled: '已取消' }
const usage = {
  barracks:'一般居民帶著實際配送的劍或弓受訓。',watchtower:'可駐守三人，弓兵在塔上增加射程。',frontierFort:'八人駐軍據點，軍事控制獨立於民用土地。',
  expansionOutpost:'己方領土邊緣。完工後逐圈拓荒，最多八格。',
  fishery:'漁夫在六格內的魚群岸邊工作。',piggery:'小麥和水飼育家畜。',butchery:'每頭家畜供應兩份肉。',
  coalMine:'已探明煤脈五格內。礦工需鎬和麵包。',ironMine:'已探明鐵脈五格內。礦工需鎬和肉類。',goldMine:'已探明金脈五格內。礦工需鎬和魚肉。',
  ironWorks:'鐵礦石與煤炭煉成鐵錠。',goldWorks:'金礦石與煤炭煉成金錠。',armoury:'生產劍或弓。按 E 切換配方。',
  nursery:'造林工持鏟子種樹，幼樹需 60 秒成熟。', farm:'農夫持鐮刀耕種，最多四塊田。',
  well:'汲水工在濕潤低地取得地下水。', windmill:'磨坊工把小麥磨成麵粉。', bakery:'麵包師用麵粉及水烘焙麵包。',
  smithy:'工具匠用鐵錠與木板製作工具。按 E 選擇種類。', villa:'提供 10 個入住名額。', manor:'提供 20 個入住名額。',
  hall: '城鎮中心提供初始倉儲。', lodge: '伐木工將在據點範圍內採集樹木。', quarry: '採石工將在據點範圍內採集石材。',
  mill: '鋸木工持鋸子將 1 原木鋸成 1 木板。', house: '提供 5 個入住名額。',
  depot: '提供 300 單位倉儲與兩個入口。', tower: '舊式塔樓。拓荒請使用拓荒哨站。',
}
const stock = (q: Partial<Stock>) => materials.filter(k => q[k]).map(k => rules.materials[k].name + ' ' + q[k]).join(' · ') || '空'
const name = (a: Site) => defs[a.building.kind].name + ' #' + a.building.id
export function picture(kind: Plan) {
  const { frame: [x,y,w,h], file } = atlas[kind]
  // A clipped viewport crops the same atlas coordinates used by Pixi without another asset copy.
  const ratio = Math.min(76 / w, 67 / h)
  return '<span class="mini-art" style="width:' + w*ratio + 'px;height:' + h*ratio + 'px">' +
    '<img alt="" src="' + import.meta.env.BASE_URL + 'art/' + file + '" style="transform-origin:0 0;transform:scale('
    + ratio + ') translate(' + -x + 'px,' + -y + 'px)"></span>'
}
function set(id: string, value: string) {
  const e = byId(id)
  if (e.textContent !== value) e.textContent = value
}

export class ConstructionPanel {
  private panel = byId('construction')
  private list = byId<HTMLSelectElement>('site-list')
  get selection() { return this.selected }
  private selected?: number
  private plan?: Plan
  private lastPreview = ''
  private elapsed = 0
  private keys = ''
  private last = 0
  private get c() { return this.session().crew.logistics?.construction }

  constructor(private session: () => MapSession) {
    const menu = byId('catalog')
    for (const k of plans) {
      const d = defs[k]
      const button = document.createElement('button')
      button.dataset.plan = k
      button.title = usage[k]
      button.innerHTML = '<div>' + picture(k) + '</div><strong>' + d.name + '</strong><small>' + d.category +
        '</small><span>' + stock(d.cost).replace(/ (\d+)/g, '&nbsp;$1') + '</span>'
      button.onclick = () => {
        this.close()
        this.plan = k
        byId('placement').hidden = false
        set('placing', d.name + ' · ' + stock(d.cost))
        set('place-hint', '點選我方領土內的空地')
        byId('world').focus()
      }
      menu.append(button)
    }
    byId('build').onclick = () => this.plan || !this.panel.hidden ? this.close() : this.open()
    for (const id of ['close-build','cancel-plan','economy','workers','stock','paths']) byId(id).addEventListener('click', () => this.close())
    byId('catalog-link').onclick = () => this.open()
    this.list.onchange = () => this.open(Number(this.list.value) || undefined)
    byId('center-site').onclick = () => {
      const a = this.c?.sites.get(this.selected!)
      if (!a) return
      const { map, camera } = this.session()
      const p = map.center(a.building)
      camera.move(p.x, p.y - 45)
    }
    const action = (kind: 'priority' | 'pause' | 'range' | 'remove', value = 0) => {
      if (this.selected) this.c?.request(this.selected, kind, value)
      if (!this.session().simulation.speed) notify('已排入指令，恢復遊戲後執行')
    }
    byId('pause-site').onclick = () => action('pause')
    byId('remove-site').onclick = () => {
      const a = this.c?.sites.get(this.selected!)
      if (!a) return
      const text = (a.state === 'Completed' ? '拆除' : '取消') + name(a) + '？未使用材料全數退還，已投入材料按種類回收 50%，無條件捨去。'
      if (confirm(text)) action('remove')
    }
    for (const [id,key] of [['site-priority','priority'],['site-range','range']] as const) {
      const el = byId<HTMLSelectElement>(id)
      el.onchange = () => { action(key, Number(el.value)); el.blur() }
    }
    window.addEventListener('keydown', e => { if (e.key === 'Escape') this.close() })
    byId('world').addEventListener('contextmenu', e => {
      if (this.plan) { e.preventDefault(); this.close() }
    })
    this.reset()
  }

  reset() {
    this.close()
    this.list.replaceChildren()
    this.keys = ''
    this.last = this.c?.last ?? 0
    byId('build').hidden = !this.c
  }

  private close() {
    this.plan = this.selected = undefined
    this.panel.hidden = byId('placement').hidden = true
    this.session().scene.preview()
    byId('build').setAttribute('aria-pressed', 'false')
    this.lastPreview = ''
  }

  open(id?: number) {
    this.close()
    if (!byId('path-panel').hidden) byId('close-paths').click()
    byId('close-stock').click()
    byId('close-crew').click()
    this.selected = id
    this.panel.hidden = false
    this.panel.scrollTop = 0
    byId('build').setAttribute('aria-pressed', 'true')
    byId('site-info').hidden = !id
    byId('catalog').hidden = !!id
    byId('catalog-guide').hidden = !!id
    byId('catalog-link').hidden = !id
    set('build-title', id ? '建築概況' : '建造選單')
    this.elapsed = 300
  }

  pick(point: Point) {
    if (!this.c) return false
    const { scene, map, changes, camera, simulation } = this.session()
    const p = map.pick(point)
    if (this.plan) {
      const { reason } = this.c.preview(this.plan, p)
      if(reason){
        let suggestion=''
        const kind=this.plan
        if(reason!=='需要目前視野')disk(map.world,p,4,id=>{
          if(suggestion)return
          const t=map.world.tiles[id]
          if(!this.c!.preview(kind,t).reason)suggestion=' · 可試 '+t.col+','+t.row
        })
        set('place-hint',reason+suggestion);notify(reason+suggestion);return true
      }
      this.c.place(this.plan, p)
      this.close()
      if (!simulation.speed) notify('藍圖已排入，恢復遊戲後檢查占地')
      return true
    }
    if(map.vision?.live(p)===false)return true
    if (scene.workers.pick(point, camera.zoom)) return false
    const b = changes.buildingAt(p)
    if (!b||b.owner!==1) return false
    if (b.kind === 'hall') {
      if (byId('logistics').hidden) byId('stock').click()
    } else this.open(b.id)
    return true
  }

  update(ms: number, cursor?: Point) {
    const c = this.c
    if (!c) return
    const { map, scene, crew, camera } = this.session()
    if (c.message) { notify(c.message); c.message = '' }
    if (c.last !== this.last) {
      this.last = c.last
      if (!this.plan && c.sites.has(c.last)) this.open(c.last)
    }
    if (this.plan) {
      if (!cursor) { scene.preview(); this.lastPreview = ''; return }
      const p = map.pick(camera.worldAt(cursor))
      const key = [crew.tick, p.col, p.row, crew.changes.revision].join()
      if (key === this.lastPreview) return
      this.lastPreview = key
      const { building, reason, waiting } = c.preview(this.plan, p)
      scene.preview(building, !reason)
      byId('placement').classList.toggle('invalid', !!reason)
      set('place-hint', reason || (waiting?'可預約 · 等工人走出地基':'可建造 · 金色為入口'))
      return
    }
    if (this.panel.hidden || (this.elapsed += ms) < 150) return
    this.elapsed = 0
    const key = [...c.sites.keys()].join()
    if (key !== this.keys) {
      this.keys = key
      this.list.replaceChildren(new Option('選擇既有工地或建築','0'),
        ...[...c.sites.values()].map(a => new Option(name(a), String(a.building.id))))
    }
    this.list.hidden = !c.sites.size
    this.list.value = String(this.selected ?? 0)
    const a = c.sites.get(this.selected!)
    if (!a) { if (this.selected) this.open(); return }
    const { building: b, materials: m } = a
    const done = a.state === 'Completed', d = defs[b.kind]
    set('site-state', a.paused ? '已暫停' : labels[a.state])
    set('site-description', usage[b.kind])
    set('site-name', name(a))
    byId('site-actions').hidden = done
    byId('progress-block').hidden = done
    byId('range-block').hidden = !done || !d.range
    byId<HTMLSelectElement>('site-range').value = String(a.range)
    byId<HTMLSelectElement>('site-priority').value = String(a.priority)
    set('pause-site', a.paused ? '恢復施工' : '暫停施工')
    set('remove-site', done ? '拆除建築' : '取消工地')
    const lines: string[] = []
    if (!done) {
      for (const [k,v] of [['grade',a.level/d.level],['work',a.work/d.work]] as const) {
        byId<HTMLProgressElement>(k + '-bar').value = v
        set(k + '-pct', Math.floor(v*100) + '%')
      }
      set('site-workers', '建築工 ' + a.jobs.size + ' / ' + d.builders)
      for (const k of materials.filter(k => a.cost[k])) {
        const have = m.stock[k] + a.paid[k]
        lines.push(rules.materials[k].name + '　送達 ' + have + '/' + a.cost[k] + '　在途 ' + m.incoming(k) + '　尚缺 ' + (a.cost[k] - have))
      }
      if (a.cost.plank && !a.paid.plank && m.stock.plank < a.cost.plank &&
        !map.world.buildings.some(x => x.owner===1&&x.kind === 'mill' && !x.stage)) lines.push('木板不足，請先建造鋸木廠')
    } else {
      for (const p of crew.logistics!.ports.filter(p => p.active && p.building === b)) {
        const label = p.port === 'warehouse' ? '庫存' : p.port === 'input' ? '輸入' : '輸出'
        lines.push(label + '　' + stock(p.stock) + '　' + sum(p.stock) + '/' + p.capacity + '　預留 ' + p.reserved)
      }
      const {production,population}=crew.logistics!
      const f = production.plants.get(b.id)
      if (f) {
        lines.push(f.recipe.name + ' · ' + production.status(f) + ' · ' + a.operators.size + ' 人')
        lines.push('已完成 ' + a.batches + ' 批　加工 ' + Math.floor(100*f.progress/f.recipe.work) + '%　按 E 管理')
      }
      const h=population?.homes.get(b.id)
      if (h) lines.push('可入住 ' + h.remaining + ' / ' + d.housing + ' 人')
    }
    set('site-stock', lines.join('\n'))
  }
}
