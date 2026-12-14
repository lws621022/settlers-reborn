import { fieldArt, pileArt } from './economy-art'
import { materials } from '../simulation/logistics/inventory'
import type { Material, Field } from '../world/model'
import { Assets, Rectangle, Texture } from 'pixi.js'
import art from '../data/art.json'

export type ArtKey = keyof typeof art
export type Textures = Record<ArtKey | Material | Field['stage'] | 'shadow' | 'flag' | 'barrier' | 'crate' | 'log' | 'plank' | 'stone-pile', Texture>

function shadow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const ctx = canvas.getContext('2d')!
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
  gradient.addColorStop(0, 'rgba(20,30,9,.86)')
  gradient.addColorStop(0.48, 'rgba(22,35,15,.57)')
  gradient.addColorStop(1, 'rgba(27,37,10,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 128, 128)
  return Texture.from(canvas)
}

export async function loadArt(): Promise<Textures> {
  const result = {} as Textures
  const base = import.meta.env.BASE_URL + 'art/'
  await Promise.all((Object.keys(art) as ArtKey[]).map(async key => {
    const { file, frame } = art[key]
    const sheet = await Assets.load<Texture>(base + file)
    sheet.source.autoGenerateMipmaps = true
    sheet.source.mipmapFilter = 'linear'
    result[key] = new Texture({ source: sheet.source, frame: new Rectangle(...frame) })
  }))
  result.shadow = shadow()
  for (const k of materials) if (!['log','stone','plank'].includes(k)) result[k]=pileArt(k)
  for (const stage of ['tilled','sown','growing','ripe','stubble'] as const) result[stage]=fieldArt(stage)
  await Promise.all((['flag', 'barrier', 'crate', 'log', 'plank', 'stone-pile'] as const).map(async key => {
    result[key] = await Assets.load<Texture>(base + key + '.svg')
  }))
  return result
}
