import {surfaceName} from '../world/atlas'
import type { Terrain, Tile } from '../world/model'
import type { Camera } from '../view/camera'
import type { Textures } from '../view/art'
import type { Projection } from '../view/projection'
import { Minimap } from './minimap'
import art from '../data/art.json'

export const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

const names: Record<Terrain, string> = {
  grass: '草地', forest: '森林', mountain: '山脈', water: '水域', sand: '沙地', rock: '岩石',
}
const images = { grass: 'shrub', forest: 'fir', mountain: 'peak', rock: 'stone' } as const

let noticeTimer = 0
export function notify(message: string) {
  const note = byId('notice')
  note.textContent = message
  note.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => { note.hidden = true }, 1800)
}

export class Hud {
  private readonly mini: Minimap
  private tile?: Tile
  constructor(private readonly map: Projection, private readonly textures: Textures) {
    this.mini = new Minimap(byId('minimap'), map)
    byId<HTMLInputElement>('seed').value = String(map.world.seed)
  }

  invalidate(ids: readonly number[]) {
    this.tile = undefined
    this.mini.invalidate(ids)
  }

  update(camera: Camera) {
    this.mini.draw(camera)
    byId('zoom').textContent = Math.round(camera.zoom * 100) + '%'
    byId<HTMLButtonElement>('out').disabled = camera.zoom <= camera.minZoom + 1e-6
    byId<HTMLButtonElement>('in').disabled = camera.zoom >= 2.1 - 1e-6
    const name = byId('nameplate')
    const hall = this.map.world.buildings.find(b => b.id === 1)
    if (!hall) {
      name.hidden = true
      return
    }
    const p = this.map.center(hall)
    const x = (p.x - camera.bounds.left) * camera.zoom
    // Keep the label clear of the doorway and the unloading animation.
    const y = (p.y - camera.bounds.top - 172) * camera.zoom - 26
    name.hidden = x < -60 || y < -30 || x > innerWidth + 60 || y > innerHeight || camera.zoom < 0.65
    name.style.left = x + 'px'
    name.style.top = y + 'px'
  }

  showTile(t: Tile) {
    if (this.tile === t) return
    if(this.map.vision?.known(t)===false){
      this.tile=undefined
      document.querySelector<HTMLElement>('.thumb')!.style.background='#121f2b'
      byId('terrain').textContent='未探索'
      for(const k of ['owner','altitude','slope'])byId(k).textContent='—'
      byId('owner').classList.remove('owned')
      byId('coords').textContent=t.col+', '+t.row
      return
    }
    if (t.terrain !== this.tile?.terrain) {
      const icon = document.querySelector<HTMLElement>('.thumb')!
      const biome = t.terrain
      if (biome === 'water' || biome === 'sand') {
        icon.style.background = biome === 'water'
          ? 'repeating-radial-gradient(90px 10px at 40% 10%,#2888b4,#50bfd0 32%,#ace7e5 42%,#3897ae 58%)'
          : 'linear-gradient(150deg,#eddfb3 35%,#bea270 38%,#e2ca88 70%,#c79e58 72%)'
      } else {
        const { file, frame: [x, y, w, h] } = art[images[biome]]
        const scale = 39 / Math.max(w, h)
        const bg = biome === 'mountain' ? '#92b8bc' : '#90ac59'
        icon.style.background = bg + ' url("' + import.meta.env.BASE_URL + 'art/' + file + '") '
          + (20 - (x + w / 2) * scale) + 'px ' + (20 - (y + h / 2) * scale) + 'px / '
          + this.textures[images[biome]].source.width * scale + 'px auto no-repeat'
      }
    }
    this.tile = t
    byId('terrain').textContent = (surfaceName(this.map.world,t) ?? names[t.terrain])+(this.map.vision?.live(t)===false?' · 記憶':'')
    byId('owner').textContent = t.owner === 1 ? '我方領土' : t.owner === null ? '無主地' : '其他領土'
    byId('owner').classList.toggle('owned', t.owner === 1)
    byId('coords').textContent = t.col + ', ' + t.row
    byId('altitude').textContent = t.height.toFixed(1) + ' m'
    byId('slope').textContent = t.slope.toFixed(1) + '°'
  }
}
