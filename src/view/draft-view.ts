import { Graphics, type Container } from 'pixi.js'
import type { Textures } from './art'
import { Camera } from './camera'
import { Projection } from './projection'
import { Scene } from './scene'
import { Minimap } from '../ui/minimap'
import { disk, MapEditor } from '../world/editor'
import { index, type Cell, type Point } from '../world/hex'
import { surfaceName, type DraftWorld } from '../world/atlas'

const viewport = () => ({ width: innerWidth, height: innerHeight })
const symbols = { fish: '魚群', coal: '煤礦', ironOre: '鐵礦', goldOre: '金礦' }
const color = { fish: 0x87ebff, coal: 0x413c3e, ironOre: 0xe88959, goldOre: 0xfad35e }
export class DraftView {
  readonly editor: MapEditor
  readonly map: Projection
  readonly camera: Camera
  private readonly scene: Scene
  private readonly mini: Minimap
  private markers = new Graphics()
  private nib = new Graphics()
  private tint=new Graphics()
  private mask?:HTMLCanvasElement
  private mode='none'
  private seen?:Uint8Array
  private readonly stop: () => void
  private revision = -1
  private dirty = new Set<number>()
  private hover = ''
  private grid = false
  constructor(
    readonly world: DraftWorld,
    stage: Container,
    textures: Textures,
    canvas: HTMLCanvasElement
  ) {
    this.editor = new MapEditor(world)
    this.map = new Projection(world)
    this.camera = new Camera(this.map, viewport())
    this.scene = new Scene(this.map, textures)
    this.scene.root.addChild(this.markers,this.tint, this.nib)
    this.mini = new Minimap(canvas, this.map)
    this.stop = this.editor.changes.subscribe((change) => {
      this.scene.invalidate(change)
      for (const id of change.ids) this.dirty.add(id)
      this.hover = ''
    })
    stage.addChild(this.scene.root)
    this.center(world.atlas.starts[0])
  }
  center(c: Cell) {
    const { x, y } = this.map.center(c),
      z = this.camera.zoom
    const bottom = innerWidth <= 760 && innerHeight > 530
    this.camera.move(
      x - (bottom ? 0 : Math.min(160, innerWidth * 0.23) / z),
      y + (bottom ? (innerHeight * 0.23) / z : 0)
    )
  }
  pick(p: Point) {
    return this.map.pick(this.camera.worldAt(p))
  }
  inspect(p: Point | undefined, radius: number) {
    const t = p && this.pick(p),
      w = this.world
    const id = t ? index(w, t) : -1
    const key = id + '|' + radius
    if (this.hover === key) return
    this.hover = key
    const g = this.nib.clear()
    if (!t) return ''
    for (const c of disk(w, t, radius)) {
      const pts = this.map.corners(w.tiles[index(w, c)]).flatMap((v) => [v.x, v.y])
      g.poly(pts).fill({ color: 0xffebb1, alpha: 0.18 }).stroke({ color: 0xffebb1, width: 1.6 })
    }
    const site = this.editor.site(id),
      r = w.resources.get(id)
    return [
      t.col + ' , ' + t.row,
      surfaceName(w, t),
      t.elevation.toFixed(1) + ' m',
      this.editor.policy.canStand(t) ? '可通行' : '受阻',
      r && (r.kind === 'tree' ? '樹木' : '石材') + ' × ' + r.amount,
      site && symbols[site.kind] + ' × ' + site.capacity,
    ]
      .filter(Boolean)
      .join(' · ')
  }
  private drawMarkers() {
    const { map, editor, world: w } = this,
      g = this.markers.clear()
    for (const t of map.visible(this.camera.bounds, 90)) {
      const id = index(w, t),
        s = editor.site(id),
        { x, y } = map.center(t)
      if (editor.landmark(id)) {
        g.poly([x - 10, y, x - 7, y - 21, x, y - 30, x + 7, y - 21, x + 10, y])
          .fill(0xefd999)
          .stroke({ width: 2, color: 0x60442b })
        g.poly([x, y - 28, x + 7, y - 21, x + 9, y, x, y]).fill(0x977457)
      }
      if (s) {
        const z = y - 15
        if (s.kind === 'fish') {
          g.ellipse(x, z, 9, 4.5).fill(color.fish).stroke({ color: 0x1a3546, width: 1.5 })
          g.poly([x + 7, z, x + 14, z - 5, x + 14, z + 5]).fill(color.fish)
          g.circle(x - 4, z - 1, 1.6).fill(0x1a3546)
        } else
          g.poly([x, z - 9, x + 8, z, x, z + 9, x - 8, z])
            .fill(color[s.kind])
            .stroke({ width: 2, color: 0xffe7af })
      }
    }
    w.atlas.starts.forEach((p, i) => {
      const { x, y } = map.center(p)
      g.ellipse(x, y, 19, 10).fill({ color: 0x123428, alpha: 0.6 }).stroke({ color: 0xffdc91, width: 2 })
      g.moveTo(x, y)
        .lineTo(x, y - 58)
        .stroke({ color: 0x493423, width: 5 })
      g.poly([x, y - 54, x + 35, y - 49, x + 24, y - 41, x + 32, y - 32, x, y - 36])
        .fill(i ? 0x993d31 : 0x2265bd)
        .stroke({ width: 2, color: 0xffeca8 })
      for (let n = 0; n <= i; n++)
        g.circle(x + 5 + 5 * (n % 4), y - 46 + 5 * Math.floor(n / 4), 1.8).fill(0xffe8a2)
      g.circle(x, y - 58, 3.8).fill(0xffd260)
    })
  }
  overlay(mode:string,seen?:Uint8Array){
    this.mode=mode;this.seen=seen;this.revision=-1
    this.mask=undefined
    if(mode==='none')return
    // Build once per preview. A camera move only composites the cached overlay.
    const mask=this.mask=document.createElement('canvas')
    mask.width=this.world.width*2
    mask.height=this.world.height
    const ctx=mask.getContext('2d')!
    ctx.fillStyle=mode==='claims'?'rgba(48,122,234,.55)':mode==='fog'?'#111e2a':'rgba(255,216,114,.45)'
    for(const [i,t] of this.world.tiles.entries()){
      if(mode==='claims'?t.owner===1:mode==='fog'?!seen?.[i]:seen?.[i])
        ctx.fillRect(2*t.col+(t.row&1),t.row,2,1)
    }
  }
  render(grid: boolean) {
    const cam = this.camera
    if (innerWidth !== cam.viewport.width || innerHeight !== cam.viewport.height) {
      cam.resize(viewport())
    }
    if (!this.dirty.size && cam.revision === this.revision && grid === this.grid) {
      if (this.scene.ground.pending) this.scene.ground.update(cam.bounds)
      return
    }
    if (this.dirty.size) this.mini.invalidate([...this.dirty])
    this.dirty.clear()
    this.revision = cam.revision
    this.grid = grid
    this.scene.update(cam, grid, true)
    this.mini.draw(cam,this.mask)
    this.drawMarkers()
    const g=this.tint.clear()
    if(this.mode!=='none')for(const t of this.map.visible(cam.bounds,60)){
      const visible=!!this.seen?.[index(this.world,t)]
      if(this.mode==='claims'?t.owner!==1:this.mode==='sight'?!visible:visible)continue
      g.poly(this.map.corners(t).flatMap(p=>[p.x,p.y])).fill({color:this.mode==='fog'?0x111e2a:this.mode==='sight'?0xffd872:0x307aea,alpha:this.mode==='fog'?.99:.34})
    }
  }
  destroy() {
    this.stop()
    this.scene.destroy()
  }
}
