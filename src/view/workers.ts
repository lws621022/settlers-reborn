import {ArmyLayer} from './army'
import { Graphics, Sprite, type Container, type Texture } from 'pixi.js'
import { mix } from '../core/random'
import type { Pose, Worker } from '../simulation/workers/model'
import type { WorkerSystem } from '../simulation/workers/system'
import type { Point } from '../world/hex'
import type { Camera } from './camera'
import type { Projection } from './projection'
import { frameIndex, workerAtlas } from './worker-art'

export function projectedPose(map: Projection, pose: Pose) {
  const a = map.center(pose.cell)
  if (!pose.next) return a
  const b = map.center(pose.next), t = pose.progress
  const offset = pose.passing ? 8 * Math.sin(Math.PI * t) / Math.hypot(b.x - a.x, b.y - a.y) : 0
  return { x: mix(a.x, b.x, t) - offset * (b.y - a.y), y: mix(a.y, b.y, t) + offset * (b.x - a.x) }
}

interface Pair { body: Sprite; shadow: Sprite; who: Worker }

export class WorkerLayer {
  readonly army:ArmyLayer
  readonly overlay = new Graphics()
  private readonly pool: Pair[] = []
  private visible = 0
  selected?: Worker
  showRoutes = false
  showSpots = false
  constructor(private readonly map: Projection, private readonly layer: Container, private readonly shade: Texture,fort:Texture) {this.army=new ArmyLayer(map,layer,fort)}

  pick(point: Point, zoom: number,military=false) {
    let best: Worker | undefined
    let limit = Math.max(14, 11 / zoom)
    for (let i = 0; i < this.visible; i++) {
      const { body, who } = this.pool[i]
      if(military?!who.weapon:who.duty||who.owner!==1)continue
      const d = Math.hypot((body.x - point.x) * 1.25, body.y - 13 - point.y)
      if (d < limit) { best = who; limit = d }
    }
    return best
  }

  private sprite(who: Worker) {
    if (this.visible === this.pool.length) {
      const body = this.layer.addChild(new Sprite())
      body.anchor.set(.5, 44 / 52)
      const shadow = this.layer.addChild(new Sprite(this.shade))
      shadow.anchor.set(.5)
      shadow.width = 27
      shadow.height = 12
      shadow.zIndex = -999
      this.pool.push({ body, shadow, who })
    }
    const pair = this.pool[this.visible++]
    pair.who = who
    pair.body.visible = pair.shadow.visible = true
    return pair
  }

  update(s: WorkerSystem, camera: Camera, alpha: number) {
    const bounds = camera.bounds, g = this.overlay.clear()
    this.army.update(s.military,alpha)
    this.visible = 0
    for(const roster of s.match?.players??[s])for (const w of roster.workers) {
      if(this.map.vision?.live(w.cell)===false)continue
      const a = projectedPose(this.map, w.previous), b = projectedPose(this.map, w)
      const x = mix(a.x, b.x, alpha), y = mix(a.y, b.y, alpha)
      if (this.showSpots&&w.owner===1) {
        if (w.target&&this.map.vision?.live(w.target)!==false) {
          const spot = this.map.center(w.target)
          g.ellipse(spot.x, spot.y, 17, 9).fill({ color: 0xf6bd42, alpha: .34 }).stroke({ color: 0xffdc7b, width: 1.6 })
        }
        if (w.next) {
          const spot = this.map.center(w.next)
          g.ellipse(spot.x, spot.y, 11, 6).stroke({ color: 0x92ffff, width: 2 })
        }
      }
      if (this.showRoutes && w.owner===1 && (!this.selected || this.selected === w) && w.path.length > w.cursor + 1) {
        g.moveTo(x, y)
        for (let i = w.cursor + 1; i < w.path.length; i++) {
          if(this.map.vision?.live(w.path[i])===false)break
          const p = this.map.center(w.path[i])
          g.lineTo(p.x, p.y)
        }
        g.stroke({ color: 0xffefae, width: 2, alpha: this.selected ? 1 : .7 })
      }
      if (x < bounds.left - 20 || x > bounds.right + 20 || y < bounds.top - 8 || y > bounds.bottom + 38) continue
      const { body, shadow } = this.sprite(w)
      const phase = s.tick + w.id * 3
      const task = w.jobId ? roster.jobs.all.get(w.jobId)?.task.kind : undefined
      const handling = task === 'pickup' || task === 'deliver'
      const frame = w.state === 'Working' ? 12 + (handling ? Math.floor(w.delay / 2) % 6 : Math.floor(phase / 3) % 6)
        : w.next || w.previous.next ? Math.floor(w.walk * 12) % 8 : 8 + Math.floor(phase / 7) % 4

      shadow.position.set(x + 2, y)
      body.position.set(x, y)
      body.zIndex = y
      const u=s.military?.unit(w.id)
      body.tint=w.owner!==s.owner&&!u?0xffb9a5:0xffffff
      if(u)this.army.pose(s.military!,u,w,body,g)
      else{
        body.texture=workerAtlas(w.profession,w.cargo?.kind)[frameIndex(w.direction,frame)]
        body.anchor.set(.5,44/52)
        body.scale.set(38/body.texture.width)
      }
      if (w === this.selected) {
        g.ellipse(x, y, 15, 8).stroke({ color: 0x392b17, width: 4 })
        g.ellipse(x, y, 15, 8).stroke({ color: 0xffe699, width: 2 })
      }
    }
    for (let i = this.visible; i < this.pool.length; i++) {
      this.pool[i].body.visible = this.pool[i].shadow.visible = false
    }
  }
}
