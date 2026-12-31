import { MilitarySystem } from './simulation/military/system'
import { TerritorySystem } from './simulation/territory/system'
import { FogOfWar,PlayerMap } from './view/fog'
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
  readonly fog?:FogOfWar
  private readonly display?:PlayerMap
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
    this.crew = restored?.crew ?? new WorkerSystem(this.changes,{count},undefined,undefined,!import.meta.env.MODE.endsWith('-bench'))
    if (!restored && import.meta.env.MODE === 'logistics-bench') fixture(this.crew)
    if (!restored && import.meta.env.MODE !== 'worker-bench') {
      const district = import.meta.env.MODE === 'industry-bench' && new URL(location.href).searchParams.has('district')
      const staff = district ? districtCrew(count) : import.meta.env.MODE === 'logistics-bench' ? legacyStaff : undefined
      new Logistics(this.crew, staff, !regression)
    }
    if(!restored&&!import.meta.env.MODE.endsWith('-bench'))new TerritorySystem(this.crew,new URL(location.href).searchParams.get('fog')==='1')
    if(this.crew.frontier&&this.crew.logistics?.modern&&!this.crew.military&&!import.meta.env.MODE.endsWith('-bench'))
      new MilitarySystem(this.crew)
    const vision=this.crew.frontier?.vision
    if(vision?.fog)this.display=new PlayerMap(vision)
    this.map = new Projection(this.display?.world??world,vision,this.crew.match?this.crew.military!.data.teams.map(t=>t.color):undefined)
    this.camera = new Camera(this.map, viewport)
    this.scene = new Scene(this.map, textures)
    if(this.display){
      this.fog=new FogOfWar(this.map,this.display.vision)
      this.scene.root.addChild(this.fog.layer)
    }
    this.hud = new Hud(this.map, textures)
    this.stop = this.changes.subscribe(change => {
      if(this.display){
        const ids=change.ids.filter(k=>this.display!.vision.counts[k])
        if(!ids.length)return
        this.display.refresh(ids)
        if(change.kind==='building'||change.kind==='appearance')this.display.buildings()
        change={...change,ids}
      }
      this.scene.invalidate(change)
      if(change.kind==='terrain')this.fog?.invalidate(change.ids)
      for (const id of change.ids) this.dirty.add(id)
    })
    this.simulation = restored?.simulation ?? new Simulation(world, [this.crew])
    this.home()
  }

  home() {
    const p = this.map.center(this.spawn)
    this.camera.move(p.x, p.y - 48)
  }

  present(canvas: HTMLCanvasElement, grid: boolean, borders: boolean, cursor?: Point) {
    const { camera, map, hud, scene } = this
    const display=this.display
    if(display?.vision.changed.size){
      const ids=[...display.vision.changed]
      display.vision.changed.clear()
      this.fog?.invalidate(ids)
      const land=display.refresh(ids)
      display.buildings()
      for(const id of ids)this.dirty.add(id)
      const revision=this.changes.revision
      if(land.length)scene.invalidate({kind:'terrain',ids:land,revision})
      scene.invalidate({kind:'appearance',ids,revision})
    }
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
    this.fog?.update(camera)
    scene.industry.update(this.crew,camera)
    scene.workers.update(this.crew, camera, this.simulation.alpha)
    if (refresh || this.previousCursor !== cursor) {
      const t = map.pick(cursor ? camera.worldAt(cursor) : camera)
      scene.highlight(cursor && map.vision?.known(t)!==false ? t : undefined)
      hud.showTile(t)
      this.previousCursor = cursor
    }
  }

  destroy() {
    this.stop()
    this.crew.destroy()
    this.fog?.destroy()
    this.scene.destroy()
  }
}
