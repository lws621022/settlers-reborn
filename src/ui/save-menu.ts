import './saves.css'
import type { GameAccess } from '../save/access'
import { SaveManager } from '../save/manager'
import type { Listing } from '../save/storage'
import { byId, notify } from './hud'

const labels = { manual: '手動', quick: '快速', auto: '自動' }
const button = (id: string) => byId<HTMLButtonElement>(id)
const time = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
const date = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const pref = 'settlers.autoMinutes'
const warning = '目前未存檔的進度將會消失。'
function message(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'QuotaExceededError') return '瀏覽器儲存空間不足，請先匯出備份或釋放空間。'
    if (error.name === 'SecurityError') return '瀏覽器已停用本機儲存。'
    return '本機存檔交易失敗，請檢查瀏覽器權限及剩餘空間。'
  }
  if (error instanceof Error && /[\u3400-\u9fff]/.test(error.message)) return error.message
  return '無法完成存讀檔，請確認存檔資料完整或改用其他備份。'
}

export class SaveMenu {
  private readonly dialog = byId<HTMLDialogElement>('save-menu')
  private readonly manager = new SaveManager()
  private readonly name = byId<HTMLInputElement>('save-name')
  private entries: Listing[] = []
  private selected?: Listing
  private busy = false
  private switched = true

  constructor(
    private access: GameAccess,
    private release: () => void
  ) {
    const auto = byId<HTMLSelectElement>('auto-save')
    try {
      this.manager.auto.set(Number(localStorage.getItem(pref) ?? 5))
    } catch {
      /* local preferences optional */
    }
    auto.value = String(this.manager.auto.minutes)
    auto.onchange = () => {
      this.manager.auto.set(Number(auto.value))
      try {
        localStorage.setItem(pref, auto.value)
      } catch {
        this.status('設定只套用於本次遊戲。')
      }
    }
    const file = byId<HTMLInputElement>('save-file')
    button('import-save').onclick = () => file.click()
    file.onchange = () => {
      const input = file.files?.[0]
      file.value = ''
      if (input)
        void this.action('正在驗證匯入存檔…', async () => {
          const entry = await this.manager.import(input)
          await this.refresh(entry)
          this.status('已匯入為新的手動存檔。選擇「讀取遊戲」即可開啟。')
        })
    }
    button('export-save').onclick = () => {
      const entry = this.selected
      if (entry)
        void this.action('正在驗證匯出存檔…', async () => {
          const a = document.createElement('a')
          a.href = URL.createObjectURL(await this.manager.export(entry))
          a.download = 'settlers-' + entry.seed + '-' + entry.tick + '.settlers.json'
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 30000)
          this.status('已送出存檔下載。')
        })
    }
    button('menu').onclick = () => this.open()
    button('back-game').onclick = button('continue-game').onclick = () => this.close()
    button('new-game').onclick = () => {
      if (confirm('開始新的隨機地圖？' + warning)) {
        this.access.newGame()
        this.close()
      }
    }
    this.dialog.oncancel = (e) => {
      e.preventDefault()
      if (!this.busy) this.close()
    }
    byId<HTMLFormElement>('save-form').onsubmit = (e) => {
      e.preventDefault()
      this.save()
    }
    button('overwrite-save').onclick = () => this.save(this.selected)
    button('load-game').onclick = () => this.load(this.selected)
    button('delete-save').onclick = () => {
      const entry = this.selected
      if (!entry || !confirm('確定永久刪除「' + entry.name + '」？')) return
      void this.action('正在刪除…', async () => {
        await this.manager.storage.remove(entry)
        await this.refresh()
        this.status('已刪除所選存檔。')
      })
    }
    button('quick-save').onclick = () => this.quick(true)
    button('quick-load').onclick = () => this.quick(false)
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.dialog.open) {
          e.stopPropagation()
          return
        }
        if (
          e.altKey ||
          e.metaKey ||
          e.ctrlKey ||
          e.isComposing ||
          byId<HTMLDialogElement>('guide').open ||
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement
        )
          return
        const k = e.key.toLowerCase()
        if (!((k === 'm' && !e.shiftKey) || (e.shiftKey && (k === 's' || k === 'l')))) return
        e.preventDefault()
        e.stopPropagation()
        if (e.repeat || this.busy) return
        if (k === 'm') this.open()
        else this.quick(k === 's')
      },
      true
    )
    document.addEventListener('visibilitychange', () => {
      this.switched = true
    })
  }

  reset() {
    this.manager.auto.set(this.manager.auto.minutes)
    this.switched = true
  }

  advance(ms: number) {
    const active =
      !this.switched && !document.hidden && !this.dialog.open && this.access.current().simulation.speed > 0
    this.switched = false
    if (this.manager.auto.advance(ms, active) && !this.busy) {
      void this.action('正在自動存檔…', async () => {
        await this.write('auto', '自動存檔')
        this.status('已自動存檔')
      })
    }
  }

  private open() {
    if (this.dialog.open || this.busy) return
    this.release()
    this.access.freeze(true)
    const s = this.access.current().crew
    byId('current-game').textContent =
      '種子 ' + s.changes.world.seed + ' · 人口 ' + s.workers.length + ' · ' + time(s.tick / 20)
    this.name.value = '聚落 ' + s.changes.world.seed + ' · ' + time(s.tick / 20)
    this.selected = undefined
    byId('save-limit').textContent = ''
    this.entries = []
    byId('save-list').replaceChildren()
    this.dialog.showModal()
    void this.action('正在整理存檔…', async () => {
      await this.refresh()
      this.status('遊戲已暫停。存檔保留在此瀏覽器，可匯出備份。')
    })
  }

  private close() {
    this.dialog.close()
    this.switched = true
    this.access.freeze(false)
    byId('world').focus()
  }

  private status(text: string, error = false) {
    if (!this.dialog.open) {
      notify(text)
      return
    }
    const footer = byId('save-message')
    footer.textContent = text
    footer.classList.toggle('save-error', error)
  }

  private async action(label: string, fn: () => Promise<void>) {
    if (this.busy) return
    this.busy = true
    this.status(label)
    this.dialog.querySelectorAll('button').forEach((el) => (el.disabled = true))
    try {
      await fn()
    } catch (e) {
      this.status(message(e), true)
    } finally {
      this.busy = false
      this.dialog.querySelectorAll('button').forEach((el) => (el.disabled = false))
      this.controls()
    }
  }

  private controls() {
    button('quick-load').disabled = !this.entries.some((e) => e.slot === 'quick')
    for (const id of ['export-save', 'delete-save', 'load-game']) button(id).disabled = !this.selected
    button('overwrite-save').disabled = this.selected?.slot !== 'manual'
    button('save-game').disabled = this.entries.filter((v) => v.slot === 'manual').length >= 20
  }

  private async refresh(prefer?: Listing) {
    this.entries = await this.manager.storage.list()
    const list = byId('save-list')
    list.replaceChildren()
    const manual = this.entries.filter((e) => e.slot === 'manual').length
    byId('save-limit').textContent = '手動 ' + manual + ' / 20'
    if (!this.entries.length) list.textContent = '尚無存檔'
    this.selected = this.entries.find((e) => e.id === prefer?.id) ?? this.entries[0]
    for (const e of this.entries) {
      const row = document.createElement('button')
      row.className = 'save-row'
      row.setAttribute('aria-pressed', String(e === this.selected))
      const img = document.createElement('img')
      img.alt = ''
      img.src =
        e.thumbnail && /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(e.thumbnail)
          ? e.thumbnail
          : './art/crest.svg'
      const details = document.createElement('span'),
        title = document.createElement('strong'),
        tag = document.createElement('em')
      tag.textContent = labels[e.slot]
      title.append(tag, document.createTextNode(e.name))
      const summary = document.createElement('span'),
        stamp = document.createElement('small')
      summary.textContent = '人口 ' + e.population + ' · 建築 ' + e.buildings + ' · ' + time(e.seconds)
      stamp.textContent =
        date.format(e.modifiedAt) + ' · v' + e.gameVersion + ' · ' + (e.bytes / 1048576).toFixed(2) + ' MiB'
      details.append(title, summary, stamp)
      row.append(img, details)
      row.onclick = () => {
        this.selected = e
        if (e.slot === 'manual') this.name.value = e.name
        for (const el of list.children) el.setAttribute('aria-pressed', String(el === row))
        this.controls()
      }
      list.append(row)
    }
  }

  private write(slot: Listing['slot'], name: string, previous?: Listing) {
    return this.manager.save(this.access.current(), slot, name, {
      previous,
      view: this.access.view(),
      thumbnail: this.access.thumbnail,
    })
  }

  private save(previous?: Listing) {
    const name = this.name.value.trim()
    if (!name) return this.status('請輸入存檔名稱。', true)
    if (previous && !confirm('將「' + previous.name + '」覆蓋為「' + name + '」？')) return
    void this.action('正在儲存…', async () => {
      const entry = await this.write('manual', name, previous)
      await this.refresh(entry)
      this.status('已儲存「' + name + '」')
    })
  }

  private quick(save: boolean) {
    void this.action(save ? '正在快速存檔…' : '正在讀取…', async () => {
      const entry = (await this.manager.storage.list()).find((v) => v.slot === 'quick')
      if (!save) return this.read(entry)
      if (entry && !confirm('確定覆蓋快速存檔？')) return this.status('已取消')
      const next = await this.write('quick', '快速存檔', entry)
      if (this.dialog.open) await this.refresh(next)
      this.status('已快速存檔')
    })
  }

  private load(entry?: Listing) {
    void this.action('正在讀取…', () => this.read(entry))
  }

  private async read(entry?: Listing) {
    if (!entry) return this.status('尚無快速存檔。')
    if (!confirm('讀取「' + entry.name + '」？' + warning)) return this.status('已取消')
    const { game, view } = await this.manager.load(entry)
    this.access.load(game, view)
    this.close()
    this.status('已讀取「' + entry.name + '」')
  }
}
