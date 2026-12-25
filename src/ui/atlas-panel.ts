import type { Container } from 'pixi.js'
import type { MapSession } from '../session'
import type { Textures } from '../view/art'
import { DraftView } from '../view/draft-view'
import {
  defaults,
  regions,
  type DraftWorld,
  type Settings,
  type Surface,
  type Allowance,
} from '../world/atlas'
import { startRegion, type Opening } from '../simulation/expedition'
import { materials } from '../simulation/logistics/inventory'
import type { Game } from '../save/schema'
import { surveyMap } from '../world/industry-map'
import { exportMap, importMap, mapLimit } from '../world/map-file'
import { type Tool, type Brush } from '../world/editor'
import type { Point } from '../world/hex'
import { makePanel } from './atlas-form'
import { byId, notify } from './hud'

const input = (id: string) => byId<HTMLInputElement>(id)
const select = (id: string) => byId<HTMLSelectElement>(id)
const btn = (id: string) => byId<HTMLButtonElement>(id)

const pressed = (b: HTMLElement, active: boolean) => b.setAttribute('aria-pressed', String(active))
const number = (id: string) => input(id).valueAsNumber
const point = (e: MouseEvent) => ({ x: e.clientX, y: e.clientY })
type Access = { current: () => MapSession; load: (g: Game) => void; freeze: (b: boolean) => void }
export class AtlasPanel {
  private dialog = makePanel()
  private plane = byId('map-plane')
  private view?: DraftView
  private tab = 'settings'
  private tool: Tool = 'terrain'
  private cursor?: Point
  private drag?: { id: number; last: Point; draw: boolean }
  private grid = false
  private pan = false
  private edited = false
  private stale = false
  private serial = 0
  private worker?: Worker
  private date = ''
  private busy = byId('map-busy')
  private get radius() {
    return this.tool === 'start' ? 0 : number('map-radius')
  }
  get active() {
    return this.dialog.open
  }
  constructor(
    private stage: Container,
    private textures: Textures,
    private access: Access
  ) {
    this.bindCanvas()
    this.dialog.oncancel = (e) => {
      e.preventDefault()
      this.close()
    }
    btn('map-close').onclick = () => this.close()
    for (const tab of this.dialog.querySelectorAll<HTMLButtonElement>('[data-atlas-tab]'))
      tab.onclick = () => this.show(tab.dataset.atlasTab!)
    for (const b of this.dialog.querySelectorAll<HTMLButtonElement>('[data-brush]'))
      b.onclick = () => this.choose(b.dataset.brush as Tool)
    for (const slider of this.dialog.querySelectorAll<HTMLInputElement>('input[type=range]')) {
      slider.oninput = () => {
        slider.nextElementSibling!.textContent = slider.value
      }
    }
    byId('map-settings').oninput = (e) => {
      if (e.target === select('map-example')) return
      this.stale = true
      btn('map-play').disabled = true
      this.status('設定已變更，請更新預覽。')
    }
    btn('map-generate').onclick = () => this.generate()
    btn('map-random').onclick = () => this.generate(true)
    select('draft-overlay').onchange=()=>{
      const view=this.view,mode=select('draft-overlay').value
      if(!view)return
      if(mode==='claims'||mode==='none'){view.overlay(mode);return}
      try{
        const candidate=startRegion(view.world,{...this.opening(),fog:true})
        view.overlay(mode,candidate.crew.frontier!.vision.seen)
        candidate.crew.destroy()
      }catch(e){select('draft-overlay').value='none';view.overlay('none');this.error(e)}
    }
    btn('map-validate').onclick = () => this.validate(true)
    btn('map-play').onclick = () => this.play()
    btn('map-home').onclick = () => {
      const v = this.view
      if (v) v.center(v.world.atlas.starts[0])
    }
    btn('map-grid').onclick = () => pressed(btn('map-grid'), (this.grid = !this.grid))
    btn('map-pan').onclick = () => {
      this.pan = !this.pan
      this.paintMode()
    }
    btn('map-undo').onclick = () => this.history(false)
    btn('map-redo').onclick = () => this.history(true)
    btn('remove-start').onclick = () => {
      this.view?.editor.removeStart(+select('map-player').value)
      this.changed()
    }
    select('map-mode').onchange = () => {
      const free = select('map-mode').value === 'free'
      byId('normal-rule').hidden = free
      byId('free-rules').hidden = !free
    }
    byId('free-rules').oninput = () => this.opening()
    this.opening()
    const file = input('map-file')
    btn('map-import').onclick = () => file.click()
    file.onchange = () => {
      const f = file.files?.[0]
      file.value = ''
      if (f)
        void this.read(async () => {
          if (f.size > mapLimit) throw Error('地圖超過 24 MiB')
          return f.text()
        })
    }
    select('map-example').onchange = () => {
      const key = select('map-example').value
      select('map-example').value = ''
      if (Object.hasOwn(regions, key)||key==='oasis')
        void this.read(async () => {
          const r = await fetch(import.meta.env.BASE_URL + 'maps/' + key + '.settlersmap.json')
          if (!r.ok) throw Error('無法取得範例地圖')
          return r.text()
        })
    }
    btn('map-export').onclick = () => this.write()
    btn('map-setup').onclick = () => this.open(false)
    btn('map-editor').onclick = () => this.open(true)
    this.choose('terrain')
  }
  private status(message: string, error = false) {
    byId('map-status').classList.toggle('error', error)
    byId('map-status').textContent = message
  }
  private error(e: unknown) {
    this.busy.hidden = true
    if (this.view) this.validate()
    this.status(
      e instanceof Error && /[\u3400-\u9fff]/.test(e.message) && e.message.length < 140
        ? e.message
        : '地圖內容不合法，請檢查資料與設定。',
      true
    )
  }
  private open(draw: boolean) {
    btn('continue-game').click()
    this.preview(this.access.current().map.world.seed, draw)
  }
  preview(seed: number, draw = false, population?: number) {
    if (this.active) return
    const session = this.access.current()
    const { atlas } = session.map.world
    const mode = atlas?.mode
    const free = population !== undefined || !!mode?.free
    select('map-mode').value = free ? 'free' : 'normal'
    select('map-mode').dispatchEvent(new Event('change'))
    for (const k of ['fast', 'unlimited', 'outside'] as const) input(k).checked = !!mode?.[k]
    input('map-pop').value = String(population ?? session.crew.config.count)
    this.access.freeze(true)
    this.dialog.showModal()
    this.show(draw ? 'draw' : 'settings')
    this.setSettings({ ...(atlas?.settings ?? defaults), seed })
    this.choose('terrain')
    this.generate()
  }
  private close(started = false) {
    if (!started && this.edited && !confirm('離開地圖編輯器？未匯出的編輯將會消失。')) return
    this.serial++
    this.worker?.terminate()
    this.worker = undefined
    this.drag = this.cursor = undefined
    this.view?.destroy()
    this.view = undefined
    input('seed').value = String(this.access.current().map.world.seed)
    this.access.current().scene.root.visible = true
    this.access.freeze(false)
    this.dialog.close()
    this.edited = false
    byId('map-issues').replaceChildren()
    byId('map-inspect').hidden = true
    byId('world').focus()
  }
  private paintMode() {
    this.plane.classList.toggle('paint', this.tab === 'draw' && !this.pan)
    pressed(btn('map-pan'), this.pan || this.tab !== 'draw')
  }
  private show(tab: string) {
    this.tab = tab
    for (const b of this.dialog.querySelectorAll<HTMLElement>('[data-atlas-tab]')) {
      const id = b.dataset.atlasTab!
      byId('map-' + id).hidden = id !== tab
      pressed(b, id === tab)
    }
    btn('map-pan').disabled = tab !== 'draw'
    this.pan = false
    this.paintMode()
    byId('map-scroll').scrollTop = 0
  }
  private choose(tool: Tool) {
    this.tool = tool
    this.pan = false
    this.paintMode()
    for (const b of this.dialog.querySelectorAll<HTMLElement>('[data-brush]'))
      pressed(b, b.dataset.brush === tool)
    byId('water-row').hidden = tool !== 'water'
    byId('land-row').hidden = tool !== 'terrain'
    byId('radius-row').hidden = tool === 'start'
    byId('start-row').hidden = tool !== 'start'
    const amount: Partial<Record<Tool, number>> = {
      tree: 6,
      stone: 120,
      coal: 288,
      ironOre: 144,
      goldOre: 72,
      fish: 9,
    }
    byId('amount-row').hidden = !amount[tool]
    input('map-amount').value = String(amount[tool] ?? 1)
  }
  private brush(): Brush {
    return {
      radius: this.radius,
      amount: number('map-amount'),
      surface: select(this.tool === 'water' ? 'water-type' : 'land-type').value as Surface,
      player: +select('map-player').value,
      tool: this.tool,
    }
  }
  private opening(): Opening {
    const supplies: Allowance = {}
    let total = 0
    for (const k of materials) {
      const n = number('s-' + k)
      supplies[k] = n
      total += n
    }
    byId('supplied').textContent = Number.isFinite(total) ? String(total) : '數值錯誤'
    return {
      fog:input('use-fog').checked,
      free: select('map-mode').value === 'free',
      population: number('map-pop'),
      supplies,
      unlimited: input('unlimited').checked,
      fast: input('fast').checked,
      outside: input('outside').checked,
    }
  }
  private setSettings(s: Settings) {
    for (const [k, v] of Object.entries(s)) {
      const e = input('m-' + k)
      e.value = String(v)
      if (e.type === 'range') e.nextElementSibling!.textContent = e.value
    }
    this.stale = false
  }
  private begin() {
    btn('map-play').disabled = true
    this.busy.hidden = false
    this.worker?.terminate()
    return ++this.serial
  }
  private generate(random = false) {
    if (this.edited && !confirm('以新地圖替換目前草稿？')) return
    if (random) input('m-seed').value = String(crypto.getRandomValues(new Uint32Array(1))[0])
    const settings = Object.fromEntries(
      Object.keys(defaults).map((k) => [
        k,
        k === 'type' ? select('m-type').value : k === 'size' ? +select('m-size').value : number('m-' + k),
      ])
    )
    const id = this.begin()
    const worker = (this.worker = new Worker(new URL('../world/region-worker.ts', import.meta.url), {
      type: 'module',
    }))
    worker.onerror = () => {
      worker.terminate()
      if (this.serial === id) this.error(Error('生成器啟動失敗'))
    }
    worker.onmessage = ({ data }) => {
      worker.terminate()
      if (this.serial !== id) return
      if (data.error) {
        this.error(Error(data.error))
        return
      }
      const w: DraftWorld = data.draft
      try {
        this.install(w, regions[w.atlas.settings.type] + ' ' + w.seed, new Date().toISOString())
      } catch (e) {
        this.error(e)
      }
    }
    worker.postMessage({...settings,minerals:input('need-ores').checked})
  }
  private install(w: DraftWorld, name: string, date: string, author = '') {
    const next = new DraftView(w, this.stage, this.textures, byId<HTMLCanvasElement>('map-mini'))
    this.view?.destroy()
    this.view = next
    this.access.current().scene.root.visible = false
    this.setSettings(w.atlas.settings)
    this.date = date
    this.edited = false
    input('map-name').value = name
    input('map-author').value = author
    byId('map-date').textContent = '建立日期 ' + date.slice(0, 10) + ' · 格式 1 · 生成器 4'
    byId('map-summary').textContent =
      regions[w.atlas.settings.type] + ' · ' + w.width + ' × ' + w.width + ' · ' + w.seed
    this.buttons()
    this.validate()
    this.busy.hidden = true
  }
  private async read(source: () => Promise<string>) {
    if (this.edited && !confirm('以匯入的地圖替換目前草稿？')) return
    const id = this.begin()
    try {
      const { draft, info } = await importMap(await source())
      if (this.serial === id) this.install(draft, info.name, info.createdAt, info.author)
    } catch (e) {
      if (this.serial === id) this.error(e)
    }
  }
  private async write() {
    if (!this.view || !this.validate(true)) return
    const id = this.begin()
    try {
      const data = await exportMap(this.view.world, {
        name: input('map-name').value,
        createdAt: this.date,
        author: input('map-author').value,
      })
      if (id !== this.serial) return
      const a = document.createElement('a')
      const url = (a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })))
      a.download = 'map-' + this.view.world.seed + '.settlersmap.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      this.edited = false
      btn('map-play').disabled = false
      this.busy.hidden = true
      this.status('已送出地圖下載。')
    } catch (e) {
      if (id === this.serial) this.error(e)
    }
  }
  private play() {
    if (!this.view || !this.validate(true)) return
    if (!confirm('以目前地圖開始遊戲？未存檔的舊聚落與未匯出的草稿會被替換。')) return
    const token = this.begin()
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (this.serial !== token || !this.view) return
        try {
          const game = startRegion(this.view.world, this.opening())
          this.access.load(game)
          this.close(true)
          notify(
            (game.simulation.world.atlas!.mode.free ? '自由建設' : '正常經濟') +
              ' · 實際人口 ' +
              game.crew.workers.length
          )
        } catch (e) {
          this.error(e)
        }
      })
    )
  }
  private buttons() {
    const e = this.view!.editor
    btn('map-undo').disabled = !e.canUndo
    btn('map-redo').disabled = !e.canRedo
    const starts = e.world.atlas.starts
    btn('remove-start').disabled = starts.length <= 1
    const p = select('map-player'),
      n = +p.value || 1
    p.replaceChildren(...starts.map((_, i) => new Option('起點 ' + (i + 1), String(i + 1))))
    if (starts.length < 8) p.add(new Option('新增起點', String(starts.length + 1)))
    p.value = String(Math.min(n, p.options.length))
    if (!this.stale) input('m-players').value = String(starts.length)
  }
  private validate(focus = false) {
    if (!this.view || this.stale) {
      this.status('請先更新預覽。', true)
      return false
    }
    const {issues,rows}=surveyMap(this.view.world,this.view.editor.changes)
    byId('map-analysis').textContent=rows[0]+' · 礦床（可達 / 總量） '+rows.slice(1).join(' · ')
    this.view.overlay('none')
    select('draft-overlay').value='none'
    const count = issues.filter((i) => i.level === 'error').length
    btn('map-play').disabled = !!count
    this.status(
      count || issues.length ? '錯誤 ' + count + ' · 警告 ' + (issues.length - count) : '地圖驗證通過',
      !!count
    )
    const list = byId('map-issues')
    list.replaceChildren(
      ...issues.slice(0, 80).map((i) => {
        const b = document.createElement('button')
        b.className = i.level
        b.textContent = (i.level === 'warning' ? '警告 · ' : '錯誤 · ') + i.message
        if (i.cell) b.onclick = () => this.view?.center(i.cell!)
        return b
      })
    )
    if (focus && issues.length) list.scrollIntoView({ block: 'nearest' })
    return !count
  }
  private changed() {
    if (!this.view) return
    this.edited = true
    this.buttons()
    this.validate()
  }
  private history(redo: boolean) {
    if (!this.view) return
    const e = this.view.editor
    if (redo ? e.canRedo : e.canUndo) {
      if (redo) e.redo()
      else e.undo()
      this.changed()
    }
  }
  private bindCanvas() {
    const plane = this.plane
    const paint = (p: Point) => {
      if (!this.view) return
      try {
        this.view.editor.paint(this.view.pick(p), this.brush())
      } catch (e) {
        this.drag = undefined
        this.view.editor.finish()
        this.buttons()
        this.error(e)
      }
    }
    plane.oncontextmenu = (e) => e.preventDefault()
    plane.onpointerdown = (e) => {
      if (!this.view || this.drag) return
      const draw = this.tab === 'draw' && !this.pan && !e.shiftKey && e.button === 0
      plane.setPointerCapture(e.pointerId)
      this.drag = { id: e.pointerId, last: point(e), draw }
      this.cursor = point(e)
      if (draw) paint(this.cursor)
    }
    plane.onpointermove = (e) => {
      if (!this.view) return
      const p = (this.cursor = point(e)),
        drag = this.drag
      if (!drag || drag.id !== e.pointerId) return
      const c = this.view.camera
      if (drag.draw) paint(p)
      else c.move(c.x + (drag.last.x - p.x) / c.zoom, c.y + (drag.last.y - p.y) / c.zoom)
      drag.last = p
    }
    plane.onpointerleave = () => {
      this.cursor = undefined
    }
    plane.onlostpointercapture =
      plane.onpointercancel =
      plane.onpointerup =
        (e) => {
          if (this.drag?.id !== e.pointerId) return
          if (this.drag.draw) {
            this.view?.editor.finish()
            this.changed()
          }
          this.drag = undefined
        }
    plane.onwheel = (e) => {
      e.preventDefault()
      const camera = this.view?.camera
      if (camera) camera.zoomTo(camera.zoom * (e.deltaY > 0 ? 0.85 : 1.18), point(e))
    }
    const mini = byId('map-mini')
    mini.onpointerdown = (e) => {
      if (!this.view) return
      const b = mini.getBoundingClientRect(),
        { map, camera } = this.view
      camera.move(((e.clientX - b.left) * map.width) / b.width, ((e.clientY - b.top) * map.height) / b.height)
    }
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.active) return
        e.stopImmediatePropagation()
        if (e.key === 'Escape' || !this.busy.hidden || this.drag) return
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
        const k = e.key.toLowerCase()
        if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) {
          this.history(k === 'y' || e.shiftKey)
          e.preventDefault()
        }
        const cam = this.view?.camera
        if (cam && k.startsWith('arrow')) {
          e.preventDefault()
          cam.move(
            cam.x + 60 * (Number(k === 'arrowright') - Number(k === 'arrowleft')),
            cam.y + 60 * (Number(k === 'arrowdown') - Number(k === 'arrowup'))
          )
        }
      },
      true
    )
  }
  render() {
    const v = this.view
    if (!v) return
    v.render(this.grid)
    const msg = v.inspect(this.cursor, this.tab === 'draw' && !this.pan ? this.radius : 0)
    if (msg !== undefined) {
      const tip = byId('map-inspect')
      tip.hidden = !msg
      tip.textContent = msg
    }
  }
}
