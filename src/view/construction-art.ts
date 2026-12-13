import { Texture } from 'pixi.js'
import type { BuildingKind, Stage } from '../world/model'
import art from '../data/art.json'
import type { Textures } from './art'

const stages = new Map<string, Texture>()
/** Compose reusable timber frames in the same projection as the completed building. */
export function constructionArt(kind: BuildingKind, stage: Stage, textures: Textures) {
  const key = kind + stage
  const cached = stages.get(key)
  if (cached) return cached
  const { frame, anchor } = art[kind]
  const canvas = document.createElement('canvas')
  canvas.width = frame[2]
  canvas.height = frame[3]
  const c = canvas.getContext('2d')!
  const unit = frame[2] / 120
  const base = frame[3] * anchor / unit
  const height = stage === 'foundation' ? 8 : base * (stage === 'frame' ? .39 : stage === 'walls' ? .64 : .82)
  c.scale(unit, unit)
  c.translate(60, base)
  const beam = (x: number, y: number, a: number, b: number, thick = 3, wood = '#9f5c27') => {
    c.beginPath()
    c.moveTo(x, y)
    c.lineTo(a, b)
    c.strokeStyle = '#4a2719'
    c.lineWidth = thick + 1.6
    c.stroke()
    c.strokeStyle = wood
    c.lineWidth = thick
    c.stroke()
    c.beginPath()
    c.moveTo(x - .45, y - .65)
    c.lineTo(a - .45, b - .65)
    c.strokeStyle = '#ffcf7f'
    c.lineWidth = .65
    c.stroke()
  }
  c.fillStyle = '#674329'
  c.beginPath()
  c.moveTo(-54, -6)
  c.lineTo(-9, -23)
  c.lineTo(52, -11)
  c.lineTo(52, 1)
  c.lineTo(10, 14)
  c.lineTo(-54, 3)
  c.fill()
  for (let i = 0; i < 9; i++) beam(-49 + 5*i, -4 - 1.7*i, 9 + 5*i, 6 - 1.65*i, 3.9, '#bc8e56')
  for (let i = 0; i < 7; i++) {
    const x = -52 + 9*i
    beam(x, .4 + 1.4*i, x+8, 1.7+1.4*i, 5, i % 2 ? '#b3a48c' : '#e0c59e')
    if (i < 5) beam(11+8*i,10-2.6*i,18+8*i,8-2.6*i,5,'#8d7e70')
  }
  if (stage !== 'foundation') {
    for (const x of [-45,-15,13,46]) beam(x,-11,x,-height)
    beam(-47,-height,48,-height+5,4)
    beam(-39,-height,1,-Math.min(base-3,height+20))
    beam(1,-Math.min(base-3,height+20),44,-height+5)
    // Progressive wall courses use the actual facade while the roof trusses stay exposed.
    const source = textures[kind].source.resource as CanvasImageSource
    const cut = Math.round(frame[3] * (stage === 'frame' ? .71 : stage === 'walls' ? .48 : .19))
    c.drawImage(source, frame[0], frame[1]+cut, frame[2], frame[3]-cut,
      -60, cut/unit-base, 120, (frame[3]-cut)/unit)
  }
  const rail = Math.min(height, base * .55)
  for (const x of [-51,-21,15,50]) {
    const y = x <= 15 ? 5+x*.13 : -2
    beam(x,y,x,y-rail-4,3.4)
    for (let i=0; i<3; i++) beam(x-2,y-rail+i,x+2,y-rail+i,.6,'#edc570')
  }
  beam(-55,-rail+1,16,-rail+10)
  beam(16,-rail+10,54,-rail-3)
  if (stage !== 'foundation') {
    beam(16,8,49,-rail)
    beam(16,-rail+10,49,-2)
    beam(-51,-rail+2,-21,3)
    beam(-51,0,-21,-rail+6)
    for (const x of [-41,-31]) beam(x,9,x+6,-rail,2)
    for (let y=5; y>-rail; y-=5) {
      const x = -41 + 6*(9-y)/(9+rail)
      beam(x,y,x+10,y,1.3,'#cd8537')
    }
  }
  const texture = Texture.from(canvas)
  texture.source.autoGenerateMipmaps = true
  texture.source.mipmapFilter = 'linear'
  stages.set(key, texture)
  return texture
}
