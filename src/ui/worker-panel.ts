import './workers.css'
import type { MapSession } from '../session'
import type { Worker } from '../simulation/workers/model'
import type { Task } from '../simulation/workers/jobs'
import type { Simulation } from '../simulation/systems'
import { index, type Cell, type Point } from '../world/hex'
import { byId, notify } from './hud'
import rules from '../data/logistics.json'
import { roles } from './logistics-panel'

const names = {
  Idle: '待命', SeekingJob: '尋找工作', WaitingPath: '等待尋路', Moving: '移動中',
  Working: '執行工作', Blocked: '等待讓路', Recovering: '重新規劃', Returning: '返回城鎮',
}
const tasks = { survey:'地質探勘', move: '移動', patrol: '巡遊', return: '返城', tree: '檢查樹木', stone: '檢查石材',
  grade: '整地', build: '施工', craft: '加工', plant:'植樹', sow:'播種', prepare:'整田', reap:'收割', transfer:'領還工具', approach: '前往候位區', harvest: '採集', pickup: '取貨', deliver: '交貨' }
const coords = (p?: Cell) => p ? p.col + ',' + p.row : '—'
const text = (id: string, value: number | string) => {
  const el = byId(id)
  if (el.textContent !== String(value)) el.textContent = String(value)
}

export class WorkerPanel {
  private readonly panel = byId('crew-panel')
  private readonly count = byId<HTMLInputElement>('population-count')
  private readonly routes = byId<HTMLInputElement>('worker-routes')
  private readonly spots = byId<HTMLInputElement>('worker-spots')
  private assigning = false
  get choosing() { return this.assigning }
  private elapsed = 0
  private get layer() { return this.session().scene.workers }

  constructor(private session: () => MapSession, regenerate: (n: number) => void) {
    byId('workers').onclick = () => this.toggle(this.panel.hidden)
    byId('close-crew').onclick = () => this.toggle(false)
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-speed]')) {
      btn.onclick = () => {
        this.session().simulation.speed = Number(btn.dataset.speed) as Simulation['speed']
        this.speed()
      }
    }
    this.routes.onchange = () => { this.layer.showRoutes = this.routes.checked }
    this.spots.onchange = () => { this.layer.showSpots = this.spots.checked }
    byId('population').onsubmit = e => {
      e.preventDefault()
      regenerate(this.count.valueAsNumber)
    }
    byId('next-worker').onclick = () => this.cycle(1)
    byId('prev-worker').onclick = () => this.cycle(-1)
    byId('locate-worker').onclick = () => {
      if (!this.layer.selected) this.cycle(1)
      const w = this.layer.selected
      if (!w) return
      const { camera, map } = this.session()
      const { x, y } = map.center(w.cell)
      camera.move(x, y)
    }
    byId('assign').onclick = () => this.mode(!this.assigning)
    byId('cancel-task').onclick = () => this.order(null)
    byId('return').onclick = () => {
      const hall = this.session().map.world.buildings[0]
      if (hall) this.order({ kind: 'return', buildingId: hall.id })
    }
    this.reset()
  }

  restoreSelection(id: number) {
    const w = this.session().crew.workers.find(w => !w.duty&&w.owner===1&&w.id === id)
    if (w) {
      this.layer.selected = w
      this.toggle(true)
    }
  }

  reset() {
    const s = this.session().crew
    this.count.value = String(s.config.count)
    this.count.max = String(s.config.maxCount)
    text('worker-count', s.residents)
    this.toggle(false)
    this.speed()
  }

  private speed() {
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-speed]')) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === this.session().simulation.speed))
    }
  }

  private mode(active: boolean) {
    this.assigning = active
    // Selection and its label must agree even before the next throttled panel update.
    this.detail(this.layer.selected)
    this.panel.classList.toggle('assigning', active)
    byId('assign').setAttribute('aria-pressed', String(active))
    text('worker-hint', active ? '點空地移動，或點樹木、石材檢查。'
      : this.layer.selected ? '點名字定位。檢查工作不採集物資。' : '點選工人或用箭頭切換，點名字可定位。')
  }

  private toggle(open: boolean) {
    if (open && !byId('construction').hidden) byId('close-build').click()
    if (open && innerWidth < 780 && !byId('logistics').hidden) byId('close-stock').click()
    if (open && !byId('path-panel').hidden) byId('close-paths').click()
    this.panel.hidden = !open
    byId('workers').setAttribute('aria-expanded', String(open))
    if (!open) this.layer.selected = undefined
    this.layer.showRoutes = open && this.routes.checked
    this.layer.showSpots = open && this.spots.checked
    this.mode(false)
    this.elapsed = 150
  }

  private cycle(delta: number) {
    const list = this.session().crew.workers.filter(w=>!w.duty&&w.owner===1)
    const current = this.layer.selected
    const i = current ? list.indexOf(current) : delta > 0 ? -1 : 0
    this.layer.selected = list[(i + delta + list.length) % list.length]
    this.mode(false)
    this.elapsed = 150
  }

  private order(task: Task | null) {
    if (this.layer.selected&&!this.layer.selected.duty) {
      if (task && this.layer.selected.cargo) { this.mode(false); notify('請先完成交付，貨物會留在工人身上'); return }
      this.session().crew.order(this.layer.selected, task)
      this.mode(false)
      notify(task ? '已指派 · ' + tasks[task.kind] : '已下達取消指令')
    }
  }

  select(point: Point) {
    const { map, crew, camera } = this.session()
    if (this.assigning && this.layer.selected) {
      const { col, row } = map.pick(point)
      const cell = { col, row }
      if(map.vision?.live(cell)===false){notify('請先派探險員取得視野');return}
      const kind = map.world.resources.get(index(map.world, cell))?.kind
      if (kind === 'tree' || kind === 'stone') this.order({ kind, cell })
      else if (crew.jobs.policy.canStand(cell)) this.order({ kind: 'move', cell })
      else notify('請選擇可站立的空地、樹木或石材')
      return
    }
    const w = this.layer.pick(point, camera.zoom)
    this.layer.selected = w
    if (w) this.toggle(true)
    else if (!this.panel.hidden) this.mode(false)
  }

  private detail(w?: Worker) {
    byId('worker-info').hidden = !w
    text('locate-worker', w ? roles[w.profession] + ' · ' + w.id : '選擇工人')
    if (!w) return
    const s = this.session().crew
    const j = w.jobId ? s.jobs.all.get(w.jobId) : s.pending(w)
    text('worker-state', names[w.state])
    const t = s.logistics?.shipping.get(w)
    text('worker-task', j ? tasks[j.task.kind] + ' #' + j.id +
      (j.task.kind === 'harvest' && j.task.baseId ? ' · 據點 #' + j.task.baseId : '') + (j.spot ? '' : ' · 等候工作格')
      : t?.phase === 'checking' ? '確認載重路線' : w.cargo ? '等待倉庫入口' : '—')
    text('worker-cargo', w.cargo ? rules.materials[w.cargo.kind].name + ' × ' + w.cargo.amount : w.tool ? rules.materials[w.tool].name : '空手')
    text('worker-goal', coords(w.cell) + ' → ' + (w.target&&s.frontier?.vision.live(w.target)===false?'視野外':coords(w.target)))
  }

  update(ms: number) {
    text('worker-count', this.session().crew.residents)
    if (this.panel.hidden || (this.elapsed += ms) < 100) return
    this.elapsed = 0
    const s = this.session().crew, r = s.routes
    let idle = 0, work = 0, moving = 0, waiting = 0
    if(this.layer.selected?.duty)this.layer.selected=undefined
    for (const { state,owner } of s.workers) {
      if(owner!==1)continue
      if (state === 'Idle' || state === 'SeekingJob') idle++
      if (state === 'Moving' || state === 'Returning') moving++
      if (state === 'Working') work++
      if (state === 'WaitingPath') waiting++
    }
    text('idle-count', idle)
    text('work-count', work)
    text('move-count', moving)
    text('wait-count', waiting)
    text('blocked-count', s.residents - idle - work - moving - waiting)
    const w = this.layer.selected
    this.detail(w)
    if (!byId<HTMLDetailsElement>('worker-debug').open) return
    text('tick-time', s.lastMs.toFixed(2) + ' / ' + ms.toFixed(1) + ' ms')
    text('queue', r.size + ' / ' + (r.totalWait * 50 / Math.max(1, r.processed)).toFixed(1) + ' ms')
    text('route-time', r.lastMs.toFixed(2) + ' ms / ' + (100 * r.cancelled / Math.max(1, r.requested)).toFixed(1) + '%')
    text('arrivals', s.arrived + ' / ' + s.recoveries)
    text('worker-request', w ? (w.requestId ?? '—') + ' / ' + w.stuck : '—')
  }
}
