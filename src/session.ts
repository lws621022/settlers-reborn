import type { Game } from './save/schema'
import industry from './data/industry.json'
import economy from './data/economy.json'
import { generateWorld } from './world/generate'
import { WorldChanges } from './world/changes'
import { Simulation } from './simulation/systems'
import { WorkerSystem } from './simulation/workers/system'
import { legacyStaff } from './data/logistics.json'
import { Logistics } from './simulation/logistics/system'
import { fixture } from '../scripts/logistics-sample'
import { districtCrew } from '../scripts/district-crew'
import settings from './data/workers.json'
import { Camera } from './view/camera'
import { Projection } from './view/projection'
import { Scene } from './view/scene'
import type { Textures } from './view/art'
import type { Point, Size } from './world/hex'
import { Hud } from './ui/hud'

/** Own the listeners and presentation caches for exactly one world. */
export class MapSession {
  readonly changes: WorldChanges
  readonly simulation: Simulation
  readonly crew: WorkerSystem
  readonly map: Projection
  readonly camera: Camera
  readonly scene: Scene
  readonly hud: Hud
  private readonly spawn
  private readonly stop: () => void
  private readonly dirty = new Set<number>()
  private cameraRevision = -1
  private previousCursor?: Point

  constructor(seed: number, textures: Textures, viewport: Size, count = settings.count, restored?:Game) {
    const regression = ['logistics-bench', 'worker-bench', 'construction-bench'].includes(import.meta.env.MODE)
    const crowd = import.meta.env.MODE === 'economy-bench' && new URL(location.href).searchParams.get('scenario')==='crowd'
    const basin = seed===industry.seed && new URL(location.href).searchParams.has('industry')
    const world = restored?.simulation.world ?? generateWorld(seed, regression || crowd ? undefined : basin ? 3 : economy.generatorVersion)
    this.spawn = world.buildings[0]
    this.changes = restored?.crew.changes ?? new WorldChanges(world)
    this.map = new Projection(world)
    this.camera = new Camera(this.map, viewport)
    this.scene = new Scene(this.map, textures)
    this.hud = new Hud(this.map, textures)
    this.stop = this.changes.subscribe(change => {
      this.scene.invalidate(change)
      for (const id of change.ids) this.dirty.add(id)
    })
    this.crew = restored?.crew ?? new WorkerSystem(this.changes, { count })
    if (!restored && import.meta.env.MODE === 'logistics-bench') fixture(this.crew)
    if (!restored && import.meta.env.MODE !== 'worker-bench') {
      const district = import.meta.env.MODE === 'industry-bench' && new URL(location.href).searchParams.has('district')
      const staff = district ? districtCrew(count) : import.meta.env.MODE === 'logistics-bench' ? legacyStaff : undefined
      new Logistics(this.crew, staff, !regression)
    }
    this.simulation = restored?.simulation ?? new Simulation(world, [this.crew])
    this.home()
  }

  home() {
    const p = this.map.center(this.spawn)
    this.camera.move(p.x, p.y - 48)
  }

  present(canvas: HTMLCanvasElement, grid: boolean, borders: boolean, cursor?: Point) {
    const { camera, map, hud, scene } = this
    const refresh = this.cameraRevision !== camera.revision || this.dirty.size > 0
    if (refresh) {
      if (this.dirty.size) hud.invalidate([...this.dirty])
      this.dirty.clear()
      scene.update(camera, grid, borders)
      hud.update(camera)
      canvas.dataset.objects = String(scene.count)
      canvas.dataset.center = [camera.x, camera.y].map(k => k.toFixed(2)).join(',')
      canvas.dataset.seed = String(map.world.seed)
      canvas.dataset.revision = String(this.changes.revision)
      this.cameraRevision = camera.revision
    } else if (scene.ground.pending) scene.ground.update(camera.bounds)
    scene.industry.update(this.crew,camera)
    scene.workers.update(this.crew, camera, this.simulation.alpha)
    if (refresh || this.previousCursor !== cursor) {
      const t = map.pick(cursor ? camera.worldAt(cursor) : camera)
      scene.highlight(cursor ? t : undefined)
      hud.showTile(t)
      this.previousCursor = cursor
    }
  }

  destroy() {
    this.stop()
    this.crew.destroy()
    this.scene.destroy()
  }
}
