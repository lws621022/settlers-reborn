export interface Cell { col: number; row: number }
export interface Point { x: number; y: number }
export interface Size { width: number; height: number }

// Pointy-top, odd-r offset storage. Directions begin NE and run clockwise.
const axialSteps = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]]
export function axial(p: Cell) {
  return { q: p.col - Math.floor(p.row / 2), r: p.row }
}

export function offset(center: Cell, [dq,dr]: number[]):Cell {
  const row=center.row+dr
  return {col:axial(center).q+dq+Math.floor(row/2),row}
}

export function neighbor(p: Cell, direction: number): Cell {
  const { q, r } = axial(p)
  const [dq, dr] = axialSteps[direction]
  return { col: q + dq + Math.floor((r + dr) / 2), row: r + dr }
}

export function distance(a: Cell, b: Cell): number {
  const q = axial(a).q - axial(b).q, r = a.row - b.row
  return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r))
}

export function inBounds(s: Size, p: Cell): boolean {
  return Number.isInteger(p.col) && Number.isInteger(p.row)
    && p.col >= 0 && p.row >= 0 && p.col < s.width && p.row < s.height
}

export function neighbors(s: Size, p: Cell): Cell[] {
  return axialSteps.map((_, i) => neighbor(p, i)).filter(n => inBounds(s, n))
}

export function index(s: Size, p: Cell): number {
  return p.row * s.width + p.col
}

export function planar(p: Cell): Point {
  return { x: p.col + (p.row & 1) * 0.5, y: p.row * Math.sqrt(3) / 2 }
}
