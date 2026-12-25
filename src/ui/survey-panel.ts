import type { MapSession } from '../session'
import type { Point } from '../world/hex'
import type { BuildingKind } from '../world/model'
import type { Logistics } from '../simulation/logistics/system'
import { distance, neighbors, index } from '../world/hex'
import { byId, notify } from './hud'
import { materials } from '../data/logistics.json'
import defs from '../data/buildings.json'
import cfg from '../data/industry.json'

export function category(k: BuildingKind) {
  if (['nursery', 'lodge', 'mill'].includes(k)) return '林業'
  if (['farm', 'well', 'windmill', 'bakery'].includes(k)) return '農業'
  if (k === 'quarry') return '石材'
  if (k === 'smithy') return '工具'
  return defs[k].category
}

export class SurveyPanel {
  private selecting = false
  private last = ''
  private readonly hint = byId('survey-hint')
  constructor(
    private session: () => MapSession,
    close: () => void
  ) {
    byId('start-survey').onclick = () => {
      close()
      this.selecting = true
      this.hint.hidden = false
      byId('world').focus()
    }
    byId('start-basin').onclick = () => {
      if (confirm('開啟固定的產業驗收地圖？未儲存的聚落進度將會遺失。')) {
        const url = new URL(location.href)
        url.search = '?industry=1'
        location.assign(url)
      }
    }
    for (const id of ['survey-cancel', 'workers', 'economy', 'paths', 'stock', 'build', 'menu'])
      document.getElementById(id)?.addEventListener('click', () => this.cancel())
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'm') this.cancel()
    })
  }
  cancel() {
    this.selecting = false
    this.hint.hidden = true
    this.last = ''
  }
  pick(point: Point) {
    if (!this.selecting) return false
    const session = this.session(),
      p = session.map.pick(point)
    if (session.crew.logistics?.industry.request(p)) {
      this.cancel()
      notify('已指定探勘區域 · ' + p.col + '，' + p.row + '　按 E 查看進度')
    } else notify('請指定尚未探查的領內空地，避開建築入口')
    return true
  }
  update(l: Logistics) {
    const s = l.s,
      { world } = s.changes,
      { nodes, surveys } = l.industry.state
    const basin = world.generatorVersion === 3
    byId('basin-name').textContent = basin ? '河谷試煉 · 固定驗收圖 808' : '一般地圖 · 種子 ' + world.seed
    const coast = nodes.filter(
      (d) =>
        s.frontier?.vision.live(d)!==false&&d.kind === 'fish' &&
        neighbors(world, d).some((p) => s.frontier?.vision.live(p)!==false && world.tiles[index(world, p)].owner === 1 && s.jobs.policy.canStand(p))
    )
    byId('coast').textContent =
      (coast.length ? '領地岸邊有 ' + coast.length + ' 處魚群' : '領內暫無可站立的魚群岸邊') +
      '　探勘員 ' +
      l.population!.counts().geologist +
      ' 人' +
      (basin && !s.frontier?.vision.fog ? '　建議先探查北側山腳（59、64、69 欄，第 58 列）。' :
        '　請探查山地或岩地附近。若領內沒有可達山腳，可能無法在本局開礦。')
    const known = nodes.filter((d) => s.frontier?.vision.live(d)!==false&&d.kind !== 'fish' && d.known)
    const list = byId('survey-results')
    const rows = [
      ...known.map((d) => ({
        p: d,
        label: materials[d.kind].name + ' · 餘 ' + d.left + ' / ' + d.capacity + '　開採 ' + d.extracted,
      })),
      ...surveys
        .filter((o) => s.frontier?.vision.live(o)!==false && (!o.done || !known.some((d) => distance(d, o) <= cfg.probeRadius)))
        .map((o) => ({ p: o, label: o.done ? (s.frontier?.vision.fog ? '目前視野內沒有探明的礦藏' : '未發現礦藏') : o.job ? '探查中' : '等待探勘員' })),
    ]
    const key = JSON.stringify(rows)
    if (key === this.last) return
    this.last = key
    list.replaceChildren()
    if (!rows.length) list.textContent = '尚無探勘紀錄。礦場只能在已探明的對應礦脈附近建造。'
    for (const { p, label } of rows) {
      const el = document.createElement('button')
      el.textContent = label + '　(' + p.col + ', ' + p.row + ')'
      el.onclick = () => {
        const { map, camera } = this.session(),
          pos = map.center(p)
        camera.move(pos.x, pos.y)
        byId('economy-close').click()
      }
      list.appendChild(el)
    }
  }
}
