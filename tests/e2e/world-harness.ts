// Test-only entry, served by an isolated Vite instance. No global hooks in production.
import { Application } from 'pixi.js'
import { MapSession } from '../../src/session'
import { loadArt } from '../../src/view/art'
import { byId } from '../../src/ui/hud'
import { index } from '../../src/world/hex'
import { tileAt } from '../../src/world/model'

const canvas = byId<HTMLCanvasElement>('world')
const app = new Application()
await app.init({ canvas, width: innerWidth, height: innerHeight, autoStart: false, preference: 'webgl' })
const session = new MapSession(240618, await loadArt(), { width: innerWidth, height: innerHeight })
const { changes, scene, map, camera } = session
app.stage.addChild(scene.root)
const hall = changes.world.buildings[0]
// Two columns west is outside the minimap's hall icon and on the level clearing.
const p = { col: hall.col - 2, row: hall.row }
const start = map.center(p)
const cursor = { x: start.x - camera.bounds.left, y: start.y - camera.bounds.top }
const render = () => {
  session.present(canvas, true, true, cursor)
  app.render()
}

render()
const initialChunks = [...scene.root.children[0].children]
const actions: Record<string, () => void> = {
  tree: () => changes.setResource(p, { kind: 'tree', amount: 6 }),
  stone: () => changes.setResource(p, { kind: 'stone', amount: 120 }),
  harvest: () => changes.setResource(p, null),
  pile: () => changes.setGoods(p, { kind: 'ore', amount: 5 }),
  pickup: () => changes.setGoods(p, null),
  release: () => changes.setOwner(p, null),
  claim: () => changes.setOwner(p, 1),
  dig: () => changes.setElevation(p, 1.5),
  restore: () => changes.setElevation(p, 3),
  demolish: () => changes.removeBuilding(1),
  rebuild: () => changes.addBuilding(hall),
}
const inspect = (action?: string) => {
  if (action) actions[action]()
  render()
  return {
    center: canvas.dataset.center, count: scene.count, revision: changes.revision,
    chunks: initialChunks.length, reused: initialChunks.filter(c => !c.destroyed).length,
    y: map.center(p).y, owner: byId('owner').textContent, height: byId('altitude').textContent,
    label: !byId('nameplate').hidden, amount: changes.world.resources.get(index(changes.world, p))?.amount,
    terrain: tileAt(changes.world, p)?.terrain,
    mini: byId<HTMLCanvasElement>('minimap').toDataURL(),
    image: app.renderer.extract.canvas({ target: app.stage, frame: app.screen }).toDataURL!(),
  }
}
Object.assign(window, { inspectChange: inspect })
export type Inspection = ReturnType<typeof inspect>
