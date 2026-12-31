import './logistics.css'
import { byId, notify } from './hud'
import type { MapSession } from '../session'
import { index, type Point } from '../world/hex'
import { materials, sum, supported } from '../simulation/logistics/inventory'
import defs from '../data/buildings.json'
import rules from '../data/logistics.json'

import config from '../data/economy.json'
import { roles as professions } from '../simulation/economy/recipes'
export const roles = Object.fromEntries(Object.entries(config.roles).map(([k,r])=>[k,r.name]))
const staple = ['log','stone','plank'] as const
const phases = { checking: '確認路線', pickup: '取貨', carrying: '等待入口', deliver: '交付中',
  completed: '完成', cancelled: '取消', failed: '失敗' }
const put = (id: string, value: number | string) => {
  const e = byId(id)
  if (e.textContent !== String(value)) e.textContent = String(value)
}

export class LogisticsPanel {
  private panel = byId('logistics')
  private select = byId<HTMLSelectElement>('shipment')
  private elapsed = 0
  private list = ''
  private tile?: number
  private get l() { return this.session().crew.logistics }

  constructor(private session: () => MapSession) {
    byId('stock').onclick = () => this.toggle(this.panel.hidden)
    byId('close-stock').onclick = () => this.toggle(false)
    const balance = byId<HTMLDetailsElement>('balance')
    balance.ontoggle = () => {
      if (balance.open) byId('balance-state').scrollIntoView({ block: 'nearest' })
    }
    for (const k of staple) {
      const el = byId<HTMLSelectElement>(k + '-priority')
      for (const [n, label] of ['低', '普通', '高'].entries()) el.add(new Option(label, String(n + 1)))
      el.onchange = () => {
        if (this.l) this.l.shipping.priorities[k] = Number(el.value)
        el.blur()
      }
    }
    for (const [key, title] of [['site','工地備料'],['input','工廠補給'],['warehouse','倉庫收貨']] as const) {
      const label = document.createElement('label')
      const el = document.createElement('select')
      el.id = 'priority-' + key
      for (const [i, name] of ['低','普通','高'].entries()) el.add(new Option(name, String(i*3)))
      el.onchange = () => { if (this.l) this.l.shipping.service[key] = Number(el.value) }
      label.append(title, el)
      byId('services').append(label)
    }
    byId('cancel-shipment').onclick = () => {
      const id = Number(this.select.value)
      if (!this.l?.shipping.active.has(id)) return
      this.l.cancel(id)
      notify('已要求取消運輸 #' + id + '，已取貨物將保留')
    }
    this.reset()
  }

  reset() {
    this.tile = undefined
    this.list = ''
    this.select.replaceChildren()
    this.toggle(false)
    byId('stock').hidden = !this.l
    if (this.l) for (const k of staple) {
      byId<HTMLSelectElement>(k + '-priority').value = String(this.l.shipping.priorities[k])
    }
    for (const key of ['site','input','warehouse'] as const) {
      byId<HTMLSelectElement>('priority-' + key).value = String(this.l?.shipping.service[key] ?? rules.service[key])
    }
    this.update(200)
  }

  private toggle(open: boolean) {
    if (open && !byId('construction').hidden) byId('close-build').click()
    if (open && !byId('path-panel').hidden) byId('close-paths').click()
    if (open && innerWidth < 780 && !byId('crew-panel').hidden) byId('close-crew').click()
    this.panel.hidden = !open
    byId('stock').setAttribute('aria-expanded', String(open))
    this.elapsed = 200
  }

  pick(point: Point) {
    const { map, scene, camera } = this.session()
    const id = index(map.world, map.pick(point))
    if (!this.l || map.world.goods.get(id)?.owner!==1 || scene.workers.pick(point, camera.zoom) && this.panel.hidden) return false
    this.tile = id
    this.toggle(true)
    return true
  }

  update(ms: number) {
    if (!this.l || (this.elapsed += ms) < 150) return
    this.elapsed = 0
    const { ledger, shipping, stores, s } = this.l
    const active = stores.filter(b => b.active && b.port === 'warehouse')
    const capacity = active.reduce((a, b) => a + b.capacity, 0)
    const booked = active.reduce((a, b) => a + b.reserved, 0)
    const stocked = active.reduce((a, b) => a + sum(b.stock), 0)
    for (const k of staple) put(k + '-stock', active.reduce((n, b) => n + b.stock[k], 0))
    if (this.panel.hidden) return
    put('capacity', stocked + ' / ' + capacity)
    put('reserved', booked)
    byId('filled').style.width = 100 * stocked / Math.max(1, capacity) + '%'
    byId('booked').style.width = 100 * booked / Math.max(1, capacity) + '%'
    const piles = this.session().map.world.goods
    const fog=s.frontier?.vision.fog
    const detail = ['入口累計等待 ' + shipping.gateTicks + ' tick · 最久 ' + shipping.gateMax + ' tick · 重試 ' + s.shippingRetries]
    for (const k of materials) {
      const b = ledger.balance(k)
      if (document.getElementById(k + '-ground')) {
        put(k + '-ground', fog?[...piles.values()].reduce((n,p)=>p.owner===s.owner&&p.kind===k?n+p.amount:n,0):b.ground)
        put(k + '-carried', b.carried)
        put(k + '-stored', b.stored)
      }
      detail.push(rules.materials[k].name + '　自由補給 ' + (s.changes.world.atlas?.grants[k] ?? 0) + '　產出 ' + ledger.produced[k] + '　交付 ' + ledger.delivered[k]
        + '\n加工 ' + ledger.processed[k] + '　用料 ' + (ledger.ingredients[k] + ledger.built[k]) + '　回收 ' + ledger.salvaged[k]
        + '\n工具持有 ' + b.equipped + '　應有 ' + b.expected + '　實有 ' + b.actual + '　差額 ' + b.difference)
    }
    const lines = []
    for (const role of professions) {
      const group = s.workers.filter(w => w.owner===1&&!w.weapon&&w.profession === role)
      if (!group.length && config.roles[role].building) continue
      const working = group.filter(w => w.state === 'Working').length
      const moving = group.filter(w => w.next).length
      lines.push(roles[role] + ' ' + group.length + ' 人　工作 ' + working + '　移動 ' + moving + '　其他 ' + (group.length - working - moving))
    }
    put('roster', lines.join('\n'))
    const p = this.tile === undefined ? undefined : piles.get(this.tile)
    put('pile-info', p?.owner===s.owner && supported(p.kind) ? rules.materials[p.kind].name + '堆 #' + p.id + ' (' + p.col + ',' + p.row
      + ')　' + p.amount + '/' + p.capacity + '　預約 ' + p.reserved : (fog?'視野內地面共 ':'地面共 ') + piles.size + ' 堆 · 點物資堆查看預約')
    const key = [...shipping.active.keys()].join(',')
    if (this.list !== key) {
      const old = this.select.value
      this.list = key
      this.select.replaceChildren(...[...shipping.active.values()].map(t => new Option(
        '#' + t.id + ' ' + rules.materials[t.kind].name + ' · 工人 ' + t.worker.id, String(t.id))))
      if (shipping.active.has(Number(old))) this.select.value = old
    }
    const t = shipping.active.get(Number(this.select.value))
    byId<HTMLButtonElement>('cancel-shipment').disabled = !t
    put('shipment-info', t ? phases[t.phase] + ' · ' + (t.source && 'inventory' in t.source ? defs[t.source.inventory.building.kind].name : '地面 #' + t.source?.id)
      + ' → ' + defs[t.store.building.kind].name + ' #' + t.store.building.id + ' · 待派 ' + shipping.pending.size
      : '目前無運輸任務' + (shipping.history.length ? ' · 上筆' + shipping.history.at(-1)!.reason : ''))
    put('balance-detail', fog?'戰爭迷霧下只顯示視野內的地面物資。完整帳本仍持續核對。':detail.join('\n'))
    put('balance-state', '核對 ' + ledger.checks + ' 次　異常 ' + ledger.errors + ' 次')
  }
}
