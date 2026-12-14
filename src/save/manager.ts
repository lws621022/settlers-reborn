import { decode, seal, serialize } from './codec'
import { fileLimit, type Game, type ViewState, type Draft, type SlotKind } from './schema'
import { snapshot } from './snapshot'
import { restore } from './restore'
import { SaveStorage, type Listing } from './storage'

export type Timings = Record<
  'snapshot' | 'checksum' | 'serialize' | 'verify' | 'write' | 'read' | 'decode' | 'restore',
  number
>
export const timings = (): Timings => ({
  snapshot: 0,
  checksum: 0,
  serialize: 0,
  verify: 0,
  write: 0,
  read: 0,
  decode: 0,
  restore: 0,
})

export class AutoTimer {
  private elapsed = 0
  minutes = 5
  set(minutes: number) {
    if (![0, 1, 5, 10, 15].includes(minutes)) return
    this.minutes = minutes
    this.elapsed = 0
  }
  advance(ms: number, active: boolean) {
    if (!active || !this.minutes) return false
    this.elapsed += ms
    if (this.elapsed < this.minutes * 60000) return false
    this.elapsed %= this.minutes * 60000
    return true
  }
}

export class SaveManager {
  readonly auto = new AutoTimer()
  constructor(readonly storage = new SaveStorage()) {}

  async save(
    game: Game,
    slot: SlotKind,
    name: string,
    options: {
      previous?: Listing
      view?: ViewState
      thumbnail?: () => string | undefined
      metrics?: Timings
    } = {}
  ) {
    const { previous, view, metrics = timings() } = options
    const start = performance.now()
    const draft = snapshot(game, { slot, name, id: previous?.id, createdAt: previous?.createdAt }, view)
    metrics.snapshot = performance.now() - start
    try {
      const image = options.thumbnail?.()
      if (image && image.length <= 100000 && /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(image))
        draft.thumbnail = image
    } catch {
      /* Saving must not depend on the graphics device. */
    }
    return this.persist(draft, metrics, previous)
  }

  private async persist(draft: Draft, metrics: Timings, previous?: Listing) {
    const t = performance.now(),
      save = await seal(draft),
      hashed = performance.now()
    const json = serialize(save),
      encoded = performance.now()
    // Validate the actual bytes and all cross-system invariants before opening a write transaction.
    restore((await decode(json)).state).crew.destroy()
    const verified = performance.now()
    const entry = await this.storage.write(save, json, previous)
    metrics.checksum = hashed - t
    metrics.serialize = encoded - hashed
    metrics.verify = verified - encoded
    metrics.write = performance.now() - verified
    return entry
  }

  private async read(entry: Listing, metrics: Timings) {
    const start = performance.now(),
      json = await this.storage.read(entry.id)
    const read = performance.now(),
      save = await decode(json)
    metrics.read = read - start
    metrics.decode = performance.now() - read
    if (save.id !== entry.id || save.checksum !== entry.checksum) throw Error('存檔已變更，請重新確認')
    return { save, json }
  }

  async load(entry: Listing, metrics = timings()) {
    const { save } = await this.read(entry, metrics)
    const t = performance.now(),
      game = restore(save.state)
    metrics.restore = performance.now() - t
    return { game, view: save.view }
  }

  async export(entry: Listing) {
    const { save, json } = await this.read(entry, timings())
    restore(save.state).crew.destroy()
    return new Blob([json], { type: 'application/json' })
  }

  async import(file: File) {
    if (file.size > fileLimit) throw Error('存檔超過 16 MiB')
    const save = await decode(await file.text())
    const { checksum, ...draft } = save
    return this.persist(
      { ...draft, id: crypto.randomUUID(), slot: 'manual', modifiedAt: Math.max(Date.now(), save.createdAt) },
      timings()
    )
  }
}
