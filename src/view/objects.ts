import {cloth} from './livery'
import { Container, Sprite } from 'pixi.js'
import defs from '../data/buildings.json'
import type { BuildingKind, Material, Stage, Field } from '../world/model'
import { constructionArt } from './construction-art'
import art from '../data/art.json'
import { field, random } from '../core/random'
import { index, type Point } from '../world/hex'
import type { ArtKey, Textures } from './art'
import type { Bounds, Projection } from './projection'

interface Item extends Point {
  key: ArtKey | Material | Field['stage'] | 'flag' | 'barrier' | 'crate' | 'log' | 'plank' | 'stone-pile'
  owner?: number
  stage?: Stage
  width: number
  tint: number
  mirror: boolean
}
const greens = [0xffffff, 0xcaf5da, 0xe4f8cd, 0xc5e8e7, 0xffefbb]

export class Scenery {
  readonly layer = new Container()
  private readonly pool: Sprite[] = []
  private count = 0

  constructor(private readonly map: Projection, private readonly textures: Textures) {}

  private sprite(key: keyof Textures, x: number, y: number, w: number, h: number, ax: number, ay: number) {
    if (this.count === this.pool.length) this.pool.push(this.layer.addChild(new Sprite()))
    const s = this.pool[this.count++]
    s.visible = true
    s.texture = this.textures[key]
    s.position.set(x, y)
    s.zIndex = key === 'shadow' ? -1000 : y
    s.anchor.set(ax, ay)
    s.scale.set(w / s.texture.width, h / s.texture.height)
    s.tint = 0xffffff
    return s
  }

  update(view: Bounds, flags: Point[]) {
    const map = this.map, { world } = map
    const objects: Item[] = []
    const add = (key: Item['key'], x: number, y: number, w: number, tint = 0xffffff, mirror = false, stage?: Stage, owner?:number) => {
      if (x + w < view.left || x - w > view.right || y + w / 2 < view.top || y - w * 1.65 > view.bottom) return
      objects.push({ key, x, y, width: w, tint, mirror, stage, owner })
    }
    for (const t of map.visible(view, 180)) {
      if (map.vision?.known(t)===false||t.terrain === 'water') continue
      const p = map.center(t), id = index(world, t), res = world.resources.get(id)
      if (world.barriers.has(id)) add('barrier', p.x, p.y, 43)
      const crop = world.fields?.get(id)
      if (crop) add(crop.stage,p.x,p.y+5,52)
      const pile = world.goods.get(id)
      if (pile) add(pile.kind === 'stone' ? 'stone-pile' : pile.kind === 'tree' || pile.kind === 'ore' ? 'crate' : pile.kind,
        p.x, p.y + 4, 25 + Math.min(10, pile.amount * 2))
      const rand = (n: number) => random(world.seed + n, t.col, t.row)
      const x = p.x + (rand(92) - 0.5) * 28, y = p.y + (rand(93) - 0.5) * 15
      const flip = rand(94) > 0.5
      if (res?.kind === 'tree') {
        const woodland = field(world.seed + 66, t.col, t.row, 8)
        const kind = rand(96) < 0.14 ? 'birch' : woodland + rand(95) * 0.48 > 0.73 ? 'fir' : 'oak'
        const width = (kind === 'fir' ? 60 : 69) * (0.68 + rand(97) * 0.58)
        add(kind, x, y, res.growth==='seedling'?16:res.growth==='young'?33:width, greens[Math.floor(rand(98) * greens.length)], flip)
      } else if (res) {
        add(res.kind, x, y, 39 + rand(99) * 34, 0xffffff, flip)
      } else if (t.terrain === 'mountain') {
        if (rand(100) < 0.75) add('peak', x, y, 78 + rand(101) * 65, 0xffffff, flip)
      }
      if (crop) continue
      const grass = t.terrain === 'forest' || t.terrain === 'grass'
      if (grass && rand(102) < (t.terrain === 'forest' ? 0.44 : 0.118)) {
        add('shrub', x + 17, y + 11, 13 + rand(103) * 24, greens[Math.floor(rand(105) * 5)], flip)
      } else if (rand(104) < (grass ? 0.07 : 0.25)) {
        add('stone', x - 14, y + 10, 8 + rand(105) * 14, 0xf7f3de, flip)
      }
    }
    for (const b of world.buildings) {
      const p = map.center(b)
      const width = defs[b.kind].width
      add(b.kind, p.x, p.y, width, 0xffffff, false, b.stage, b.owner)
      for (const [i, k] of (b.supplies ?? []).entries()) {
        add(k === 'stone' ? 'stone-pile' : k, p.x - width * .29 + 30*i, p.y + 13, 30)
      }
    }
    for (const flag of flags) add('flag', flag.x, flag.y, 31,0xffffff,false,undefined,1)

    this.count = 0
    objects.sort((a, b) => a.y - b.y)
    for (const { key, x, y, width: w } of objects) {
      const width = key === 'flag' ? 20 : w * 1.45
      this.sprite('shadow', x + width * 0.1, y, width, width * 0.42, 0.5, 0.5)
    }
    for (const { key, x, y, width, tint, mirror, stage, owner } of objects) {
      const tex = this.textures[key]
      const h = width * tex.height / tex.width
      const s = this.sprite(key, x, y, mirror ? -width : width, h, key === 'flag' ? 0.16 : 0.5,
        key === 'flag' ? 0.95 : key === 'barrier' || key === 'crate' || key === 'log' || key === 'plank' || key === 'stone-pile' || !(key in art) ? 0.85 : art[key as ArtKey].anchor)
      if (['tilled','sown','growing','ripe','stubble'].includes(key)) {
        s.zIndex=-1001
        s.anchor.y=.62
      }
      if (stage) s.texture = constructionArt(key as BuildingKind, stage, this.textures)
      if(!stage&&owner&&map.colors&&(key==='hall'||key==='flag'||key==='barracks'||key==='watchtower'))s.texture=cloth(tex,map.colors[owner])
      s.tint = tint
    }
    for (let i = this.count; i < this.pool.length; i++) this.pool[i].visible = false
    return objects.length
  }
}
