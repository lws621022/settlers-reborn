import { clamp, mix, random, smooth } from '../../core/random'
import type { Point } from '../../world/hex'
import levels from '../../data/world.json'

// Seamless multi-scale grain. Compute once, then reuse in all chunks and seeds.
const side = 512
const grain = new Float32Array(side * side)
const fleck = new Float32Array(side * side)
const ripple = new Float32Array(side * side)
function layer(x: number, y: number, sx: number, sy = sx) {
  const i = Math.floor(x / sx), j = Math.floor(y / sy)
  const a = smooth(x / sx - i), b = smooth(y / sy - j)
  const k = (i + 1) % (side / sx), l = (j + 1) % (side / sy)
  return mix(mix(random(sx, i, j), random(sx, k, j), a),
    mix(random(sx, i, l), random(sx, k, l), a), b) - 0.5
}
for (let y = 0; y < side; y++) {
  for (let x = 0; x < side; x++) {
    const i = y * side + x
    grain[i] = layer(x, y, 64, 32) * 0.56 + layer(x, y, 32, 16) * 0.36
      + layer(x, y, 8, 4) * 0.25 + layer(x, y, 4, 2) * 0.14
    fleck[i] = layer(x, y, 2) * 0.6 + (random(74, x, y) - 0.5) * 0.6
    ripple[i] = layer(x, y, 32, 4) + layer(x, y, 8, 2) * 0.55
  }
}

// Pack into RGBA8 using the browser's native little-endian pixel buffer.
function rgb(r: number, g: number, b: number) {
  return 0xff000000 | (clamp(b, 0, 255) << 16) | (clamp(g, 0, 255) << 8) | clamp(r, 0, 255)
}

export function paint(x: number, y: number, elevation: number, moisture: number, light: number, halls: Point[], atlas=false) {
  const i = ((y & 511) << 9) + (x & 511)
  const cloud = grain[i], fine = fleck[i], wave = ripple[i]
  const shore = atlas ? clamp(1 - Math.abs(elevation)*.75) : 0
  const height = elevation + cloud * (.32 + shore*1.1) + fine * 0.06
  if (height < 0) {
    const shoal = clamp(1 + height / 2.9)
    const coast = clamp(1 + height / 0.74)
    const foam = clamp(1 + height * 12 + fine * 0.7)
      + clamp(1 - Math.abs(height + 0.27 + cloud * 0.1) * 40) * 0.48
    const glint = Math.max(0, wave + fine * 0.12 - 0.40) * 160
    const l = cloud * 12 + wave * 21 + glint + foam * 102
    return rgb(21 + 7 * shoal + 89 * coast + l, 94 + 83 * shoal + 40 * coast + l,
      140 + 43 * shoal + 17 * coast + l * 0.84)
  }
  const forest = clamp((moisture - 0.43) * 5 + cloud * 0.32)
  const c = light + cloud * 41 + fine * 24
  const sun = clamp((0.55 - moisture) * 3 + cloud * 0.67)
  let r = 110 + sun * 38 - forest * 50 + c
  let g = 166 + sun * 17 - forest * 40 + c * 0.85
  let b = 65 - sun * 6 + forest * 3 + c * 0.55

  if (height < levels.beachLevel + 0.5) {
    const sand = clamp((levels.beachLevel - height) * 3 + 0.5 + cloud + fine * 0.25)
    const wet = clamp(1 - height * 4)
    r = mix(r, 235 + c * 0.65 - 37 * wet, sand)
    g = mix(g, 211 + c * 0.7 - 18 * wet, sand)
    b = mix(b, 148 + c * 0.85 - 4 * wet, sand)
  } else if (height > levels.rockLevel - 1) {
    const rock = clamp((height - levels.rockLevel) * 0.64 + cloud + 0.4)
    const stone = 129 + c * 1.6 + fine * 24 + 5 * (height - levels.rockLevel)
    r = mix(r, stone, rock)
    g = mix(g, stone + 2, rock)
    b = mix(b, stone - 3, rock)
  }
  if (moisture < 0) {
    const dune = Math.sin(y*.11+x*.04+cloud*2)*8+c*.72
    const dry = clamp(-moisture*2)
    r=mix(r,225+dune,dry)
    g=mix(g,177+dune,dry)
    b=mix(b,100+dune,dry)
  }
  if (atlas && height > 13) {
    const ice=clamp((height-13)/4+cloud*.7)
    r=mix(r,219+c*.65,ice)
    g=mix(g,232+c*.56,ice)
    b=mix(b,249+c*.4,ice)
  }
  // Worn earth at the hall entrance. Purely visual, no road or pathfinding data.
  for (const hall of halls) {
    const dx = x - hall.x, dy = y - hall.y
    if (Math.abs(dx) >= 160 || Math.abs(dy) >= 110) continue
    const yard = clamp((1 - dx * dx / 13200 - dy * dy / 3000) * 1.2 + cloud * 0.56 + fine * 0.13)
    const trail = dy > 0 ? clamp((21 - Math.abs(dx + 12 + dy * dy * 0.008)) / 10 + cloud) * clamp((105 - dy) / 58) : 0
    const dust = Math.max(yard, trail) * 0.92
    r = mix(r, 199 + c, dust)
    g = mix(g, 154 + c, dust)
    b = mix(b, 88 + c, dust)
  }
  return rgb(r, g, b)
}
