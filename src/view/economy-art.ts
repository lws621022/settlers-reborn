import { Texture } from 'pixi.js'
import type { Material, Field } from '../world/model'

/** Shared miniature drawings in local coordinates, centered on the porter's palms. */
export function item(c: CanvasRenderingContext2D, kind: Material) {
  const ink = '#422819'
  const path = (d: string, fill: string, stroke = ink, line = 1.2) => {
    const p = new Path2D(d)
    if (fill) {
      c.fillStyle = fill
      c.fill(p)
    }
    if (stroke) {
      c.strokeStyle = stroke
      c.lineWidth = line
      c.stroke(p)
    }
  }
  const tint = (a: string, b: string, d: string) => {
    const g = c.createLinearGradient(-7, -2, 6, 3)
    g.addColorStop(0, a)
    g.addColorStop(0.45, b)
    g.addColorStop(1, d)
    return g
  }
  const block = (d: string, g: CanvasGradient) => {
    const p = new Path2D(d)
    c.fillStyle = g
    c.fill(p)
    c.strokeStyle = ink
    c.lineWidth = 1.4
    c.stroke(p)
  }
  c.lineJoin = 'round'
  const metal = tint('#546875', '#f5ffff', '#7d8b9b')
  if (kind === 'water') {
    block('M-7 -5H7L5 6Q0 9 -5 6Z', tint('#ab5932', '#eeb965', '#693a20'))
    path('M-7 -4C-8 -10 8 -10 7 -4C6 0 -6 0 -7 -4', '#60d9f6')
    path('M-6 2Q0 5 6 2 M-7 -4 Q0 -15 7 -4', '', '#454953', 1.6)
    path('M-4 -5H1', '', '#e8ffff')
  } else if (kind === 'grain') {
    for (let i = -2; i <= 2; i++) {
      c.save()
      c.rotate(i * 0.24)
      path('M0 7V-6', '', '#713f16', 3)
      path('M0 7V-7', '', '#ffbe26', 1.5)
      path('M0 -1L-2 -6L0 -10L2 -6Z', '#ffdf65', '#915021', 0.8)
      path('M0 -2l-2 -3M0 -5l2 -2', '', '#d47b14', 0.7)
      c.restore()
    }
    path('M-4 0L4 1V3L-4 2Z', '#f8edb8')
  } else if (kind === 'flour') {
    block('M-3 -5L-6 -8H5L3 -5Q11 6 6 7Q0 9 -6 7Q-9 6 -3 -5Z', tint('#d8ae75', '#fff8d8', '#bb874b'))
    path('M-4 -5H4M-2 0L2 4M-2 4L2 0', '', '#8e501f', 1.6)
  } else if (kind === 'bread') {
    block('M-10 1Q-8 -6 1 -6Q10 -6 10 1Q10 6 0 6Q-10 6 -10 1Z', tint('#ad541e', '#ffc352', '#b15a23'))
    path('M-5 -3l3 4M-1 -4l3 4M3 -4l3 4', '', '#fff4af', 1.6)
  } else if (kind === 'iron') {
    block('M-10 0L3 -5L9 -3L10 2L-3 7L-10 5Z', metal)
    path('M-10 0L-3 2L9 -3L3 -5Z', '#ebf6ff')
    path('M-3 2L-3 7', '', '#53687b')
  } else {
    const heads: Partial<Record<Material, string>> = {
      axe: 'M1 -2L3 -7L9 -5L5 0L2 1Z',
      pickaxe: 'M0 -8Q11 -6 8 4L5 -2Z',
      shovel: 'M1 -4L5 0L11 -6L7 -9Z',
      hammer: 'M0 -6L4 -9L11 -2L7 2Z',
      sickle: 'M-6 -7Q11 -10 3 0L6 2Q16 -10 -6 -7Z',
      saw: 'M-5 1L10 -9L10 -4L7 -5L7 -2L4 -3L4 0L1 -1L1 2L-3 5Z',
    }
    path('M-8 7L5 -4', '', ink, 4)
    path('M-8 7L5 -4', '', '#eab26d', 2.2)
    if (heads[kind]) block(heads[kind]!, metal)
  }
}

function draw(width: number, height: number, fn: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width * 3
  canvas.height = height * 3
  const c = canvas.getContext('2d')!
  c.scale(3, 3)
  c.translate(width / 2, height / 2)
  fn(c)
  return Texture.from(canvas)
}

export const pileArt = (kind: Material) =>
  draw(36, 28, (c) => {
    for (const [x, y] of [
      [-6, 2],
      [6, 3],
      [0, -3],
    ]) {
      c.save()
      c.translate(x, y)
      item(c, kind)
      c.restore()
    }
  })

export const fieldArt = (stage: Field['stage']) =>
  draw(54, 42, (c) => {
    for (let j = 0; j < 6; j++) {
      c.beginPath()
      const a = -22 + 4 * j,
        b = 6 + 2 * j
      c.moveTo(a, b)
      c.lineTo(a + 22, b - 11)
      c.lineWidth = 5.4
      c.strokeStyle = j % 2 ? '#885126' : '#633a21'
      c.stroke()
      c.lineWidth = 1.1
      c.strokeStyle = '#cf884c'
      c.stroke()
      if (stage === 'tilled') continue
      const ripe = stage === 'ripe'
      for (let i = 0; i < 8; i++) {
        const x = a + 3 * i,
          y = b - 1.5 * i,
          h = (ripe ? 14 : stage === 'growing' ? 9 : 3) + ((i + j) % 3)
        c.strokeStyle = ripe ? '#ffc547' : stage === 'stubble' ? '#cf9550' : '#93cf30'
        c.lineWidth = 1.7
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(x - 1, y - h)
        c.stroke()
        if (ripe) {
          c.fillStyle = (i + j) % 2 ? '#fff194' : '#e68016'
          c.beginPath()
          c.ellipse(x - 1, y - h, 1.4, 3, 0.4, 0, Math.PI * 2)
          c.fill()
        }
      }
    }
  })
