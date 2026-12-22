import { MovementPolicy } from '../navigation/policy'
import { type DraftWorld, type NodeKind, type Surface, type Site, base, heightFor } from './atlas'
import { WorldChanges } from './changes'
import type { Resource } from './model'
import { distance, index, inBounds, neighbors, type Cell } from './hex'

export const tools = {
  terrain: '地貌',
  water: '水域',
  raise: '升高',
  lower: '降低',
  smooth: '平滑',
  tree: '植樹',
  stone: '石材',
  coal: '煤礦',
  ironOre: '鐵礦',
  goldOre: '金礦',
  fish: '魚群',
  start: '起點',
  claim: '領土',
  release: '撤領',
  landmark: '界碑',
  erase: '橡皮擦',
}
export type Tool = keyof typeof tools
export interface Brush {
  tool: Tool
  radius: number
  surface: Surface
  amount: number
  player: number
}
export interface BrushCell {
  cover: Surface
  elevation: number
  moisture: number
  owned: boolean
  resource?: Resource
  site?: Site
  landmark: boolean
}
type Delta = { cells: Map<number, BrushCell>; starts?: Cell[] }
type Stroke = { before: Delta; after: Delta }
const delta = (): Delta => ({ cells: new Map() })
export function disk(w: DraftWorld, c: Cell, r: number) {
  const cells: Cell[] = []
  for (let row = c.row - r; row <= c.row + r; row++)
    for (let col = c.col - r; col <= c.col + r; col++) {
      const p = { row, col }
      if (inBounds(w, p) && distance(p, c) <= r) cells.push(p)
    }
  return cells
}

/** One drag is one undo step. The first snapshot of each touched hex wins. */
export class MapEditor {
  readonly changes: WorldChanges
  readonly policy: MovementPolicy
  private past: Stroke[] = []
  private future: Stroke[] = []
  private stroke?: Stroke
  private last?: Cell
  private sites: Map<number, Site>
  private monuments: Set<number>
  constructor(readonly world: DraftWorld) {
    if (world.buildings.length) throw Error('不能編輯進行中的遊戲')
    this.changes = new WorldChanges(world)
    this.policy = new MovementPolicy(this.changes)
    this.sites = new Map(world.atlas.sites.map((o) => [o.id, o]))
    this.monuments = new Set(world.atlas.landmarks)
  }
  get canUndo() {
    return !!this.past.length
  }
  get canRedo() {
    return !!this.future.length
  }
  site(id: number) {
    return this.sites.get(id)
  }
  landmark(id: number) {
    return this.monuments.has(id)
  }
  private read(i: number): BrushCell {
    const w = this.world,
      t = w.tiles[i]
    return {
      cover: w.atlas.cover[i],
      elevation: t.elevation,
      moisture: t.moisture,
      owned: t.owner === 1,
      site: this.site(i),
      landmark: this.landmark(i),
      resource: w.resources.get(i),
    }
  }
  private apply({ cells, starts }: Delta) {
    for (const [i, p] of cells) {
      if (p.site) this.sites.set(i, p.site)
      else this.sites.delete(i)
      if (p.landmark) this.monuments.add(i)
      else this.monuments.delete(i)
    }
    this.changes.editDraft(cells, starts)
  }
  private change(c: Cell, b: Brush) {
    const w = this.world,
      i = index(w, c),
      a = this.read(i)
    const k = b.tool
    if (k === 'terrain' || k === 'water') {
      if (!Object.hasOwn(base, b.surface) || (k === 'water') !== (base[b.surface] === 'water'))
        throw Error('選取的地貌類型錯誤')
      a.cover = b.surface
      a.elevation = heightFor[b.surface]
      a.moisture = b.surface === 'forest' ? 0.82 : b.surface === 'desert' ? 0.08 : 0.4
      if (base[a.cover] === 'water') {
        a.resource = undefined
        a.owned = false
        a.landmark = false
      }
      if (
        a.site &&
        (a.site.kind === 'fish' ? base[a.cover] !== 'water' : !['rock', 'mountain'].includes(base[a.cover]))
      )
        a.site = undefined
    } else if (k === 'raise' || k === 'lower' || k === 'smooth') {
      const ring = [c, ...neighbors(w, c)]
      const value =
        k === 'smooth'
          ? ring.reduce((n, p) => n + w.tiles[index(w, p)].elevation, 0) / ring.length
          : a.elevation + (k === 'raise' ? 0.5 : -0.5)
      a.elevation = Math.min(
        100,
        Math.max(base[a.cover] === 'water' ? -20 : 0.1, Math.round(value * 100) / 100)
      )
    } else if (k === 'claim' || k === 'release') a.owned = k === 'claim' && base[a.cover] !== 'water'
    else if (k === 'erase') {
      a.resource = undefined
      a.site = undefined
      a.landmark = false
    } else if (k === 'landmark') {
      if (base[a.cover] !== 'water') a.landmark = true
    } else if (k === 'stone' || k === 'tree') {
      if (base[a.cover] !== 'water') a.resource = { ...c, id: i, amount: b.amount, kind: k }
    } else if (k !== 'start') a.site = { id: i, capacity: b.amount, kind: k as NodeKind }
    return a
  }
  paint(c: Cell, b: Brush) {
    const w = this.world
    if (
      !inBounds(w, c) ||
      !Number.isInteger(b.radius) ||
      b.radius < 0 ||
      b.radius > 8 ||
      !Number.isSafeInteger(b.amount) ||
      b.amount < 1 ||
      b.amount > 1000000
    )
      throw Error('畫筆數值超出範圍')
    if (this.last && !distance(this.last, c)) return
    const s = (this.stroke ??= { before: delta(), after: delta() })
    const part = delta()
    if (b.tool === 'start') {
      const starts = w.atlas.starts.slice()
      if (!Number.isInteger(b.player) || b.player < 1 || b.player > 8 || b.player > starts.length + 1)
        throw Error('請依序建立起點')
      s.before.starts ??= starts.slice()
      starts[b.player - 1] = { col: c.col, row: c.row }
      part.starts = s.after.starts = starts
    } else {
      const p = this.last ?? c,
        n = Math.max(1, distance(p, c) * 2)
      for (let j = 1; j <= n; j++) {
        const mid = {
          col: Math.round(p.col + ((c.col - p.col) * j) / n),
          row: Math.round(p.row + ((c.row - p.row) * j) / n),
        }
        for (const t of disk(w, mid, b.radius)) {
          const id = index(w, t)
          if (s.before.cells.has(id)) continue
          s.before.cells.set(id, this.read(id))
          const a = this.change(t, b)
          part.cells.set(id, a)
          s.after.cells.set(id, a)
        }
      }
    }
    this.last = { col: c.col, row: c.row }
    this.apply(part)
  }
  finish() {
    if (this.stroke && (this.stroke.after.cells.size || this.stroke.after.starts)) {
      this.past.push(this.stroke)
      this.future = []
      if (this.past.length > 64) this.past.shift()
    }
    this.last = this.stroke = undefined
  }
  removeStart(n: number) {
    this.finish()
    if (this.world.atlas.starts.length <= 1 || !this.world.atlas.starts[n - 1]) return
    const before = { ...delta(), starts: this.world.atlas.starts.slice() },
      after = { ...delta(), starts: before.starts.filter((_, i) => i !== n - 1) }
    this.apply(after)
    this.stroke = { before, after }
    this.finish()
  }
  undo() {
    this.finish()
    const s = this.past.pop()
    if (s) {
      this.apply(s.before)
      this.future.push(s)
    }
  }
  redo() {
    this.finish()
    const s = this.future.pop()
    if (s) {
      this.apply(s.after)
      this.past.push(s)
    }
  }
}
