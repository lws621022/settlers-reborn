import { item } from './economy-art'
import { Rectangle, Texture } from 'pixi.js'
import type { Profession } from '../simulation/workers/model'
import type { Material } from '../world/model'

// Drawing coordinates are local to the worker's feet. Each row faces one odd-r direction.
// Frames 0–7 walk, 8–11 idle, 12–17 inspect the ground.
const size = 52, density = 3, frames = 18
const cloth: Record<Profession, string> = {
  explorer:'#527342',miner:'#764636',smelter:'#b94c2d',armourer:'#35486f',keeper:'#a46072',butcher:'#dcc9ac',fisher:'#258596',geologist:'#4b6773',
  farmer:'#bd823b', planter:'#557936', sawyer:'#9f5644', waterman:'#377f9d',
  smith:'#64465d', baker:'#e8cd93', miller:'#54837b',
  general: '#2466ad', forester: '#287450', quarrier: '#aa4232', porter: '#895091', builder: '#be7222',
}

function draw(c: CanvasRenderingContext2D, direction: number, frame: number, role: Profession, cargo?: Material) {
  const colour = cloth[role]
  const back = direction === 0 || direction === 5
  const side = direction === 1 || direction === 4
  const mirror = direction >= 3
  const x = side ? 1 : 0.68, y = side ? 0 : back ? -0.52 : 0.52
  const walking = frame < 8, work = frame >= 12
  const phase = frame * Math.PI / 4
  const stride = walking ? Math.cos(phase) : 0
  const bend = work ? (1 - Math.cos((frame - 12) * Math.PI / 3)) / 2 : 0
  const lift = walking ? Math.sin(phase) ** 2 * 1.8 : work ? -3 * bend : Math.sin(frame * Math.PI / 2) * .85
  c.lineJoin = c.lineCap = 'round'
  c.scale(mirror ? -1 : 1, 1)
  const ink = '#392431'
  const fill = (path: Path2D, colour: string | CanvasGradient, line = 0) => {
    if (line) { c.strokeStyle = ink; c.lineWidth = line; c.stroke(path) }
    c.fillStyle = colour
    c.fill(path)
  }
  const shape = (d: string, col: string | CanvasGradient, line = 0) => fill(new Path2D(d), col, line)
  const oval = (px: number, py: number, a: number, b: number, col: string | CanvasGradient, line = 0) => {
    const path = new Path2D()
    path.ellipse(px, py, a, b, 0, 0, Math.PI * 2)
    fill(path, col, line)
  }
  const shade = (r: number, high: string, mid: string, dark: string) => {
    const dx = mirror ? r : -r
    const g = c.createLinearGradient(dx, -2, -dx, 3)
    g.addColorStop(0, high); g.addColorStop(.46, mid); g.addColorStop(1, dark)
    return g
  }
  const stroke = (d: string, col: string, width: number) => {
    c.lineWidth = width
    c.strokeStyle = col
    c.stroke(new Path2D(d))
  }
  function leg(sign: number) {
    const shift = sign * stride * 6.4
    const fx = -sign * y * 5 + shift * x, fy = sign * 1.3 + shift * y - Math.max(0, sign * Math.sin(phase)) * (walking ? 3 : 0)
    const kx = (fx - sign * y * 5) / 2 + 1.7 + bend * 2
    const d = 'M' + (-sign * y * 5) + ' -11 L' + kx + ' ' + (-6 - lift) + ' L' + fx + ' ' + (fy - 2)
    stroke(d, ink, 5.9); stroke(d, sign < 0 ? '#543435' : '#985639', 4.3)
    oval(fx + x, fy - 1, 3.5, 2.2, shade(3, '#aa6541', '#502c26', '#241d21'), 1.6)
    stroke('M' + (fx - 1) + ' ' + (fy - 3.3) + 'h2.5', '#cd9159', 1.1)
  }
  leg(-1); leg(1)
  c.translate(0, -10 - lift)
  c.rotate(.04 * stride + bend * .38)
  function arm(sign: number) {
    const ax = -sign * y * 9
    const hx = ax + x * (cargo || work ? 7 : 1 - sign * stride * 6)
    const hy = cargo ? -8 + sign + bend * 6 : -1 + sign * 2 - y * sign * stride * 5 - (work ? 6 - bend * 8 : 0)
    const d = 'M' + ax + ' -9 Q' + (ax - 2) + ' -5 ' + hx + ' ' + hy
    stroke(d, ink, 6.4); stroke(d, sign > 0 ? '#d6b78a' : '#92705c', 5)
    stroke('M' + (ax - 1) + ' -9 l-.3 3', '#fff1c3', 2.6)
    if(sign>0 && role==='fisher'){
      const tip=Math.min(21,hx+11), top=hy-10+bend*6
      stroke('M'+hx+' '+hy+' Q'+(hx+3)+' '+(hy-13)+' '+tip+' '+top,ink,2.6)
      stroke('M'+hx+' '+hy+' Q'+(hx+3)+' '+(hy-13)+' '+tip+' '+top,'#eab765',1.3)
      if(work){
        stroke('M'+tip+' '+top+'L20 8','#fff1c6',.9)
        oval(20,8,1.6,2,'#e6532b',.7)
      }
    }
    if (sign > 0 && role==='explorer'){
      c.save()
      c.translate(hx, hy)
      c.rotate(work ? -.38 - bend*.62 : .32 + .14*stride)
      stroke('M0 6V-18',ink,3.6)
      stroke('M0 6V-18','#c78d48',1.9)
      shape('M-3 -18L-3 -25L3 -25L4 -18Z','#fbc765',1)
      oval(0,-21,2,2.5,'#fff4ba')
      c.restore()
    }
    if (sign > 0 && work && (role === 'keeper' || role === 'butcher' || role === 'smelter')) {
      c.save()
      c.translate(hx, hy)
      c.rotate(-.65 + bend * 1.3)
      if (role === 'keeper') {
        // Tilt a little grain scoop as the worker leans over the trough.
        stroke('M0 0L6 -3', ink, 3)
        shape('M4 -4L13 -5L12 0Q6 3 4 -4Z', '#bd7736', 1.1)
        oval(8.5, -4, 4.5, 1.7, '#ffda72', .7)
        if (bend > .35) for (let i = 0; i < 3; i++)
          oval(12 + i, -4 + bend * (4 + 3 * i), .85, 1.3, '#ffe282')
      } else if (role === 'butcher') {
        stroke('M0 0L1 -9', ink, 3.2)
        shape('M0 -7L0 -15L6 -14L7 -7Z', '#bfced4', 1)
        stroke('M5 -13L6 -8', '#f0fbfa', 1.2)
      } else {
        stroke('M-1 2L10 -8L13 -6M1 2L9 -4L13 -5', ink, 2.4)
        oval(12, -6, 2.7, 2.4, '#f5691e', .8)
        oval(12, -7, 1.5, 1, '#ffda69')
      }
      c.restore()
    }
    if (sign > 0 && (role==='armourer'||role==='miner'||role==='geologist'||role === 'forester' || role === 'quarrier' || role === 'builder' || role === 'smith' || role === 'planter' || role === 'farmer' || role === 'sawyer')) {
      c.save()
      c.translate(hx, hy)
      c.rotate(work ? -.38 + 1.8 * bend : .48 + .15 * stride)
      stroke('M0 4 V-12', ink, 3.4)
      stroke('M0 4 V-12', '#e6ac64', 1.7)
      const steel = shade(4, '#ffffff', '#c4d9e0', '#536175')
      if (role === 'farmer') shape('M-1 -11 Q13 -17 1 -22 Q9 -17 0 -14Z',steel,1.3)
      else if (role === 'planter') shape('M-4 -12L-3 -18L0 -21L3 -18L4 -12Z',steel,1.2)
      else if (role === 'sawyer') shape('M-2 -4L-3 -19L1 -18L0 -16L3 -15L1 -13L3 -12L1 -10L3 -9L1 -7L3 -6L2 -4Z',steel,1.3)
      else if (role === 'builder' || role === 'smith'||role==='armourer') {
        shape('M-5 -15 H5 V-10 H-5 Z', shade(6, '#ffc976', '#986231', '#4e2e1b'), 1.7)
        stroke('M-3 -14V-11M3 -14V-11', '#d2dcea', 1.3)
      } else if (role === 'forester') shape('M-2 -14 L2 -14 Q4 -14 6 -16 L7 -9 L-2 -11Z', steel, 1.6)
      else shape('M-7 -10 Q0 -17 8 -10 L3 -11 H-3 Z', steel, 1.7)
      c.restore()
    }
    oval(hx, hy, 2.5, 2.7, shade(2.5, '#ffdda0', '#ed985a', '#924433'), 1.3)
  }
  function bundle() {
    c.save()
    c.translate(6 * x, -9 + bend * 6 + y * 3)
    c.rotate(-.25 + .06 * stride)
    if (cargo && !['log','plank','stone'].includes(cargo)) item(c,cargo)
    else if (cargo === 'plank') {
      for (const y of [-4,0]) {
        c.save()
        c.translate(0, y)
        shape('M-13 0 L-11 -3 H13 V3 H-13 Z', shade(11,'#ffe4a0','#e8a54c','#8d5124'), 1.5)
        stroke('M-12 0H12', '#905628', 1.1)
        c.restore()
      }
      stroke('M-7 -6V3M8 -6V3','#68402b',2)
    } else if (cargo === 'log') {
      shape('M-10 -4 H10 Q15 0 10 4 H-10Z', shade(10, '#f7b161', '#9f4d23', '#592516'), 2)
      stroke('M-7 -2 H9', '#ffd083', 1.2)
      stroke('M0 -4V4', '#edce94', 2.1)
      oval(-10, 0, 3.6, 4.2, '#ffce78', 1.5)
      oval(-10, 0, 1.8, 2, '#aa5428')
    } else {
      shape('M-8 3 L-7 -4 L0 -7 L7 -4 L8 3 L1 6Z', shade(8, '#d7dee0', '#8e9caf', '#404358'), 2)
      shape('M-7 -4 L0 -7 L7 -4 L0 -1 Z', '#ffedca')
      shape('M0 -1 L7 -4 L8 3 L1 6Z', '#494e60')
    }
    c.restore()
  }
  arm(-1)
  if (back && cargo) bundle()
  shape('M-6 1 Q-5 -3 -7 -9 Q-6 -14 0 -14 Q7 -14 6 -8 L5 -4 L7 1 Q0 4 -6 1Z',
    shade(6, '#7ad7f3', colour, '#102948'), 2)
  shape('M-6 -4 Q0 -2 6 -5 L6 -2 Q0 0 -6 -1Z', '#5b3022', 1)
  if (!back) oval(4 * x, -2.8, 1.6, 1.5, '#ffd05b')
  shape('M-7 -11 L4 -14 L6 -11 L2 -7 L-5 -9Z', '#ac2e21', 1)
  stroke('M-5 -11l6 1', '#ff7450', 1.4)
  if (!back && cargo) bundle()
  arm(1)
  c.translate(1 + bend * 2, -16.5)
  c.scale(.90,.91)
  oval(0, 0, 7.4, 7.2, shade(7, '#a34c23', '#70301a', '#301b21'), 1.9)
  if (!back) {
    oval(side ? 4 : 2, 1, side ? 4.5 : 6.1, 5.9, shade(7, '#ffe5a6', '#f6ad6b', '#bd6033'), 1)
    oval(side ? .5 : -3, 1.8, 2, 2.3, '#e38752', 1)
    oval(side ? 6.7 : 5.9, .6, 1, 1.6, '#2c1a23')
    if (!side) oval(.6, .8, 1.1, 1.6, '#2c1a23')
    oval(side ? 8 : 3.7, 2.3, 1.9, 1.5, '#ffb273')
    oval(side ? 4 : 0, 3, 1.4, .84, '#d76646')
    stroke(side ? 'M5 4.6l1 .1' : 'M2 4.6q1 1 3 0', '#823723', .9)
  } else {
    stroke('M-5 0q1 4 2 4M0 0l1 4M4 0l1 2', '#aa5428', 1.6)
  }
  c.translate(-.6, back ? -4.5 : -3.2)
  c.rotate(back ? -.14 : .09)
  oval(0, 0, 11.2, back ? 6.4 : 4, shade(10, '#ffe09a', '#e5a13e', '#8d4320'), 2)
  shape('M-7 0 Q-7 -8 -4 -8 Q0 -10 5 -8 Q7 -7 7 0 Q1 4 -7 0Z',
    shade(7, '#fff2b1', '#efa943', '#a34b20'), 1.4)
  shape('M-7 -3 Q0 0 7 -3 L7 0 Q0 3 -7 0Z', colour)
  stroke('M-6 -5 Q-5 -9 1 -8 M-10 0 Q-8 2 -4 2', '#fff2a5', 1.4)
  oval(-4, -.9, 1.4, 1.2, '#ffdc66')
}

const atlases = new Map<string, Texture[]>()
export function workerAtlas(profession: Profession, cargo?: Material) {
  const key = profession + (cargo ?? '')
  const existing = atlases.get(key)
  if (existing) return existing
  const sheet = document.createElement('canvas')
  const pitch = density * size
  sheet.width = pitch * frames
  sheet.height = pitch * 6
  const ctx = sheet.getContext('2d')!
  const rects: Rectangle[] = []
  for (let d = 0; d < 6; d++) for (let i = 0; i < frames; i++) {
    ctx.save()
    ctx.translate((i * size + 26) * density, (d * size + 44) * density)
    ctx.scale(density, density)
    draw(ctx, d, i, profession, cargo)
    ctx.restore()
    rects.push(new Rectangle(i * pitch, d * pitch, pitch, pitch))
  }
  const { source } = Texture.from(sheet)
  source.autoGenerateMipmaps = true
  source.mipmapFilter = 'linear'
  const atlas = rects.map(frame => new Texture({ source, frame }))
  atlases.set(key, atlas)
  return atlas
}
export const frameIndex = (direction: number, frame: number) => direction * frames + frame
