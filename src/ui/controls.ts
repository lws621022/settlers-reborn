import type { Point } from '../world/hex'
import type { Camera } from '../view/camera'
import { byId, notify } from './hud'

export interface Actions {
  camera: Camera
  home(): void
  select(point: Point): void
  regenerate(seed: number): void
}

const center = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const movements = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright'])
const hotkeys: Record<string, string> = {
  ' ': 'home', home: 'home', '+': 'in', '=': 'in', '-': 'out', '0': 'zoom',
  k:'army', t:'frontier', e: 'economy', c: 'build', b: 'border', g: 'grid', f: 'full', p: 'paths', j: 'workers', l: 'stock', '?': 'help',
}

export class Controls {
  private keys = new Set<string>()
  private pointers = new Map<number, Point>()
  private tap?: Point
  cursor?: Point
  showGrid = false
  showTerritory = true
  constructor(private readonly actions: Actions) {
    this.bindMap()
    this.bindHud()
  }

  private bindMap() {
    const el = byId('world')
    el.addEventListener('wheel', e => {
      e.preventDefault()
      const camera = this.actions.camera
      const delta = e.deltaY * (e.deltaMode === 0 ? 1 : 24)
      this.cursor = { x: e.clientX, y: e.clientY }
      camera.zoomTo(camera.zoom * Math.exp(-delta * 0.00155), this.cursor)
    }, { passive: false })

    el.addEventListener('pointerdown', e => {
      if (e.button > 1) return
      el.focus()
      el.setPointerCapture(e.pointerId)
      el.classList.add('drag')
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      this.tap = this.pointers.size === 1 && e.button === 0 ? this.pointers.get(e.pointerId) : undefined
      this.cursor = undefined
    })
    el.addEventListener('pointermove', e => {
      const p = { x: e.clientX, y: e.clientY }
      const prev = this.pointers.get(e.pointerId)
      if (!prev) {
        this.cursor = p
        return
      }
      const c = this.actions.camera
      if (this.tap && length(this.tap, p) > 4) this.tap = undefined
      if (this.tap) return
      const second = [...this.pointers].find(([id]) => id !== e.pointerId)?.[1]
      if (second) {
        const a = center(prev, second), b = center(p, second)
        c.zoomTo(c.zoom * length(p, second) / Math.max(length(prev, second), 1), a)
        c.move(c.x + (a.x - b.x) / c.zoom, c.y + (a.y - b.y) / c.zoom)
      } else c.move(c.x + (prev.x - p.x) / c.zoom, c.y + (prev.y - p.y) / c.zoom)
      this.pointers.set(e.pointerId, p)
    })
    el.addEventListener('pointerup', e => {
      const p = { x: e.clientX, y: e.clientY }
      if (this.tap && length(this.tap, p) <= 4 && this.pointers.has(e.pointerId)) {
        this.actions.select(this.actions.camera.worldAt(p))
      }
      this.tap = undefined
    })
    el.addEventListener('lostpointercapture', e => {
      this.tap = undefined
      this.pointers.delete(e.pointerId)
      if (!this.pointers.size) el.classList.remove('drag')
    })
    el.addEventListener('pointerleave', () => { this.cursor = undefined })
    const mini = byId('minimap')
    const navigate = (e: PointerEvent) => {
      const { left, top, width, height } = mini.getBoundingClientRect()
      const c = this.actions.camera
      c.move((e.clientX - left) / width * c.map.width, (e.clientY - top) / height * c.map.height)
    }
    mini.addEventListener('pointerdown', e => {
      mini.setPointerCapture(e.pointerId)
      navigate(e)
    })
    mini.addEventListener('pointermove', e => { if (mini.hasPointerCapture(e.pointerId)) navigate(e) })
  }

  private bindHud() {
    const guide = byId<HTMLDialogElement>('guide')
    const input = byId<HTMLInputElement>('seed')
    byId('generate').onsubmit = e => {
      e.preventDefault()
      const seed = Number(input.value)
      if (!Number.isInteger(seed) || seed > 0xffffffff || seed < 0) {
        notify('種子範圍為 0 至 4294967295')
        return
      }
      input.blur()
      this.actions.regenerate(seed)
    }
    byId('random').onclick = () => {
      this.actions.regenerate(crypto.getRandomValues(new Uint32Array(1))[0])
    }
    byId('help').onclick = () => { this.release(); guide.showModal() }
    byId('home').onclick = () => this.actions.home()
    byId('zoom').onclick = () => this.actions.camera.zoomTo(1)
    byId('out').onclick = () => this.actions.camera.zoomTo(this.actions.camera.zoom / 1.2)
    byId('in').onclick = () => this.actions.camera.zoomTo(this.actions.camera.zoom * 1.2)
    byId('grid').onclick = () => {
      this.showGrid = !this.showGrid
      byId('grid').setAttribute('aria-pressed', String(this.showGrid))
      this.actions.camera.revision++
    }
    byId('border').onclick = () => {
      this.showTerritory = !this.showTerritory
      byId('border').setAttribute('aria-pressed', String(this.showTerritory))
      this.actions.camera.revision++
    }
    byId('full').onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen()
      } catch { notify('此瀏覽器無法進入全螢幕') }
    }
    input.onfocus = () => { this.keys.clear(); input.select() }
    window.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || guide.open || byId<HTMLDialogElement>('save-menu').open || e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') return
      if (e.target instanceof HTMLSelectElement && (e.key.startsWith('Arrow') || e.key === ' ')) return
      const key = e.key.toLowerCase()
      if (movements.has(key)) {
        e.preventDefault()
        this.keys.add(key)
      } else if (!e.repeat && key === 'i') {
        byId('debug').hidden = !byId('debug').hidden
      } else if (!e.repeat && Object.hasOwn(hotkeys, key)) {
        if (key === ' ' && (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        byId(hotkeys[key]).click()
      }
    })
    window.addEventListener('keyup', e => { this.keys.delete(e.key.toLowerCase()) })
    window.addEventListener('blur', () => { this.keys.clear(); this.cursor = undefined })
  }

  release() {
    this.keys.clear()
    this.tap = this.cursor = undefined
    const canvas = byId('world')
    for (const id of this.pointers.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    this.pointers.clear()
    canvas.classList.remove('drag')
  }

  advance(seconds: number) {
    if (!this.keys.size) return
    const dir = (a: string, b: string) => Number(this.keys.has(a) || this.keys.has(b))
    const dx = dir('d', 'arrowright') - dir('a', 'arrowleft')
    const dy = dir('s', 'arrowdown') - dir('w', 'arrowup')
    const c = this.actions.camera
    const speed = Math.min(0.08, seconds) * 610 / c.zoom / Math.max(Math.hypot(dx, dy), 1)
    c.move(c.x + dx * speed, c.y + dy * speed)
  }
}
