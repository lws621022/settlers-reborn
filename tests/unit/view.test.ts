import { expect, it } from 'vitest'
import { generateWorld } from '../../src/world/generate'
import { neighbor } from '../../src/world/hex'
import { tileAt } from '../../src/world/model'
import { Projection } from '../../src/view/projection'
import { Camera } from '../../src/view/camera'

const w = generateWorld(10)
const projection = new Projection(w)

it('picks projected cell centres and shares exact corners on slopes', () => {
  expect(w.tiles.every(t => projection.pick(projection.center(t)) === t)).toBe(true)
  const peak = w.tiles.find(t => t.terrain === 'mountain')!
  const vertices = projection.corners(peak)
  for (let i = 0; i < 6; i++) {
    const n = tileAt(w, neighbor(peak, i))!
    const shared = projection.corners(n)[(i + 4) % 6]
    expect(vertices[i].x).toBeCloseTo(shared.x)
    expect(vertices[i].y).toBeCloseTo(shared.y)
  }
})
it('keeps the tile under the wheel anchor fixed and constrains panning', () => {
  const c = new Camera(projection, { width: 1200, height: 800 })
  c.move(2600, 1800)
  const point = { x: 290, y: 640 }, before = c.worldAt(point)
  c.zoomTo(1.8, point)
  expect(c.worldAt(point).x).toBeCloseTo(before.x)
  expect(c.worldAt(point).y).toBeCloseTo(before.y)
  c.move(-100, 9000)
  expect(c.bounds.left).toBeCloseTo(0)
  expect(c.bounds.bottom).toBeCloseTo(projection.height)
  const visible = [...projection.visible(c.bounds, 100)]
  expect(visible.length).toBeLessThan(w.tiles.length / 8)
  expect(visible.length).toBeGreaterThan(30)
})
