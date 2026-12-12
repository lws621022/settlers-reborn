/** Pure 32-bit hash. Adding a draw to one stream never shifts any other cell. */
export function random(seed: number, x: number, y: number): number {
  let v = seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77)
  v = Math.imul(v ^ (v >>> 16), 0x7feb352d)
  v = Math.imul(v ^ (v >>> 15), 0x846ca68b)
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296
}

export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (t: number) => t * t * (3 - 2 * t)

export function noise(seed: number, x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y)
  const u = smooth(x - i), v = smooth(y - j)
  return mix(
    mix(random(seed, i, j), random(seed, i + 1, j), u),
    mix(random(seed, i, j + 1), random(seed, i + 1, j + 1), u),
    v,
  )
}

export function field(seed: number, x: number, y: number, scale: number) {
  x /= scale
  y /= scale
  return noise(seed, x, y) * 0.55 + noise(seed + 1, x * 2.1, y * 2.1) * 0.28
    + noise(seed + 2, x * 4.3, y * 4.3) * 0.12 + noise(seed + 3, x * 8, y * 8) * 0.05
}
