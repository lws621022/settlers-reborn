import './paths.css'
import { affectsRoutes, Pathfinder } from '../navigation/pathfinder'
import type { Destination, Profile } from '../navigation/policy'
import { index, type Cell, type Point } from '../world/hex'
import type { MapSession } from '../session'
import { RouteOverlay } from '../view/route'
import { byId, notify } from './hud'

type Tool = 'start' | 'end' | 'barrier'
const coords = (p: Cell) => p.col + ', ' + p.row
const statuses = {
  ok: '可抵達', 'blocked-start': '起點無法站立', 'blocked-goal': '終點無法站立', unreachable: '沒有可通行的路徑',
}

export class PathTool {
  private readonly finder: Pathfinder
  private readonly overlay: RouteOverlay
  private readonly stop: () => void
  private readonly panel = byId('path-panel')
  private readonly profileInput = byId<HTMLSelectElement>('profile')
  private readonly approach = byId<HTMLInputElement>('approach')
  private readonly blocked = byId<HTMLInputElement>('blocked')
  private start?: Cell
  private end?: Cell
  private tool: Tool = 'start'
  private get profile() { return this.profileInput.value as Profile }

  constructor(private readonly session: MapSession) {
    this.finder = new Pathfinder(session.changes)
    this.overlay = new RouteOverlay(session.map)
    session.scene.root.addChild(this.overlay.root)
    this.stop = session.changes.subscribe(({ kind }) => {
      if (!affectsRoutes(kind) || this.panel.hidden) return
      this.overlay.invalidate()
      this.search()
    })
    byId('paths').onclick = () => this.toggle(this.panel.hidden)
    byId('close-paths').onclick = () => this.toggle(false)
    byId('clear-path').onclick = () => this.reset()
    byId('retry').onclick = () => this.search()
    for (const button of this.panel.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      button.onclick = () => this.mode(button.dataset.tool as Tool)
    }
    this.profileInput.onchange = () => {
      this.overlay.invalidate()
      this.search()
      this.profileInput.blur()
    }
    this.approach.onchange = () => this.search()
    this.toggle(!this.panel.hidden, true)
  }

  private toggle(open: boolean, initializing=false) {
    if(open&&this.session.fog){notify('尋路除錯需要完整視野，請在開局時關閉迷霧');return}
    if (open && !byId('crew-panel').hidden) byId('close-crew').click()
    if (open && !byId('logistics').hidden) byId('close-stock').click()
    this.panel.hidden = !open
    byId('paths').setAttribute('aria-pressed', String(open))
    byId('game').classList.toggle('testing', open)
    this.overlay.root.visible = open
    this.reset(initializing || open)
  }

  private reset(preserve=false) {
    this.start = this.end = undefined
    if (!preserve) {
      const {crew,changes}=this.session
      const keep=new Set(crew.military?.data.posts.filter(p=>p.fixed).map(p=>index(changes.world,p.cell)))
      if(!keep.size)changes.clearBarriers()
      else for(const k of changes.world.barriers)if(!keep.has(k))changes.setBarrier(changes.world.tiles[k],false)
    }
    this.mode('start')
    this.search()
  }

  private mode(tool: Tool) {
    this.tool = tool
    for (const button of this.panel.querySelectorAll('[data-tool]')) {
      button.setAttribute('aria-pressed', String(button.getAttribute('data-tool') === tool))
    }
    if (tool === 'barrier') byId('path-hint').textContent = '點選空地放置路障，再點一次移除'
    else byId('path-hint').textContent = tool === 'start' ? '在地圖上選擇起點' : '在地圖上選擇終點'
  }

  select(point: Point) {
    if (this.panel.hidden) return
    const { changes, map } = this.session
    const { col, row } = map.pick(point)
    const p = { col, row }, id = index(changes.world, p)
    if (this.tool === 'barrier') {
      // Civilian displacement is part of the dynamic obstacle test. Keep military
      // posts and duty stations protected without blocking a passer-by's cell.
      const { military, traffic } = this.session.crew
      const remove = changes.world.barriers.has(id)
      if (map.vision?.live(p) === false || military?.data.posts.some(b => b.fixed && index(changes.world, b.cell) === id)
        || (!remove && (traffic.occupants.get(id)?.duty || traffic.inbound.get(id)?.duty ||
          military?.data.units.some(u => u.station && index(changes.world, u.dest) === id)))) {
        notify('請避開據點與軍事值勤格')
        return
      }
      if (!remove && (!this.finder.policy(this.profile).canStand(p) || changes.world.goods.has(id) || changes.fields.has(id))) {
        notify('請選擇可站立的空地')
        return
      }
      changes.setBarrier(p, !remove)
      return
    }
    if (this.tool === 'start') {
      this.start = p
      this.mode('end')
    } else {
      this.end = p
      if (!this.start) this.mode('start')
    }
    this.search()
  }

  private target(end: Cell): Destination {
    if (!this.approach.checked) return end
    const { changes } = this.session
    const building = changes.buildingAt(end)
    if (building) return { buildingId: building.id }
    if (changes.world.resources.has(index(changes.world, end))) return { resource: end }
    return end
  }

  private search() {
    const { start, end } = this
    const hint = byId('path-hint')
    const retry = byId<HTMLButtonElement>('retry')
    retry.disabled = !(start && end)
    this.panel.dataset.status = ''
    if (!start || !end) {
      for (const id of ['steps', 'cost', 'expanded', 'duration', 'cache']) byId(id).textContent = '—'
      this.overlay.draw(start, end)
      if (this.tool !== 'barrier') {
        if (start) hint.textContent = '起點 ' + coords(start) + '　請選擇終點'
        if (end) hint.textContent = '終點 ' + coords(end) + '　請選擇起點'
      }
      return
    }
    const request = { start, target: this.target(end), profile: this.profile }
    const begin = performance.now()
    const result = this.finder.find(request)
    const elapsed = performance.now() - begin
    const { path, expanded, hit, status } = result
    this.overlay.draw(start, end, path?.cells)
    this.panel.dataset.status = status
    hint.textContent = path
      ? coords(start) + '  →  ' + coords(path.cells.at(-1)!) + ('col' in request.target ? '' : ' · 工作格')
      : statuses[status]
    byId('steps').textContent = path ? path.cells.length - 1 + ' 步' : '—'
    byId('cost').textContent = path ? String(path.cost) : '—'
    byId('expanded').textContent = String(expanded)
    byId('duration').textContent = elapsed < 0.01 ? '< 0.01 ms' : elapsed.toFixed(2) + ' ms'
    byId('cache').textContent = hit ? '命中' : status.startsWith('blocked') ? '未查詢' : '未命中'
  }

  update(seconds: number) {
    if (!this.panel.hidden) this.overlay.update(this.session.camera,
      this.finder.policy(this.profile), this.blocked.checked, seconds)
  }

  destroy() {
    this.stop()
    this.finder.destroy()
  }
}
