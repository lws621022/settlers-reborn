import type { Camera } from '../view/camera'
import type { Projection } from '../view/projection'
import { index } from '../world/hex'
import type { Terrain, Tile } from '../world/model'
import { random } from '../core/random'
import { DX, DY } from '../view/projection'

const colors: Record<Terrain, number[]> = {
  water: [32, 116, 157], sand: [232, 204, 135], forest: [46, 100, 52],
  grass: [142, 176, 77], rock: [137, 129, 105], mountain: [182, 182, 172],
}

export class Minimap {
  private faction(id:number,fallback:string){
    const tint=this.map.colors?.[id]
    return tint===undefined?fallback:'#'+tint.toString(16).padStart(6,'0')
  }
  private readonly base = document.createElement('canvas')
  constructor(private readonly canvas: HTMLCanvasElement, private readonly map: Projection) {
    this.base.width = canvas.width = 512
    this.base.height = canvas.height = 304
    if(map.vision?.fog){this.cells(map.world.tiles.map((_,i)=>i));return}
    if (map.world.atlas) { this.paint(map.world.tiles); return }
    // Use identical clipping for initial and subsequent passes at patch edges.
    for (let y = 0; y < canvas.height; y += 32) {
      for (let x = 0; x < canvas.width; x += 32) this.patch(x, y)
    }
  }

  /** Clip repaint to the damaged area, including old marker positions. */
  invalidate(ids: readonly number[]) {
    if(this.map.vision?.fog){this.cells(ids);return}
    const { map, base } = this
    const sx = base.width / map.width, sy = base.height / map.height
    const patches = new Set<number>()
    const cols = Math.ceil(base.width / 32)
    for (const id of ids) {
      const t = map.world.tiles[id]
      const x = map.centers[id].x * sx, y = (t.row + 0.5) * DY * sy
      for (let i = Math.max(0, Math.floor((x - 10) / 32)); i <= Math.min(cols - 1, Math.floor((x + 10) / 32)); i++) {
        for (let j = Math.max(0, Math.floor((y - map.maxRise * sy - 10) / 32)); j <= Math.floor((y + 10) / 32); j++) {
          patches.add(j * cols + i)
        }
      }
    }
    for (const id of patches) this.patch((id % cols) * 32, Math.floor(id / cols) * 32)
  }

  // Disjoint pixel rectangles avoid rebuilding overlapping 32px patches on every sight event.
  private cells(ids:readonly number[]){
    const {map,base}=this,{world,vision}=map, ctx=base.getContext('2d')!
    const w=base.width/world.width,h=base.height/world.height
    for(const id of ids){
      const t=world.tiles[id],x=Math.round((t.col+(t.row&1)*.5)*w),y=Math.round(t.row*h)
      const tw=Math.round((t.col+1+(t.row&1)*.5)*w)-x,th=Math.round((t.row+1)*h)-y
      const rgb=colors[t.terrain],r=world.resources.get(id)
      ctx.fillStyle=!vision!.seen[id]?'#111e2a':world.goods.has(id)?'#ffe799':t.owner===1?this.faction(1,'#2565bd'):t.owner===2?this.faction(2,'#a3362b'):
        r?.kind==='tree'?'#245731':r?.kind==='stone'?'#cabb98':'rgb('+rgb.join(',')+')'
      ctx.fillRect(x,y,tw,th)
      if(vision!.seen[id]&&!vision!.counts[id]){ctx.fillStyle='rgba(20,35,55,.65)';ctx.fillRect(x,y,tw,th)}
    }
  }

  private patch(x: number, y: number) {
    const { map, base } = this, ctx = base.getContext('2d')!
    const sx = base.width / map.width, sy = base.height / map.height
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, 32, 32)
    ctx.clip()
    ctx.clearRect(x, y, 32, 32)
    this.paint([...map.visible({ left: x / sx, top: y / sy,
      right: (x + 32) / sx, bottom: (y + 32) / sy }, 12 / Math.min(sx, sy))])
    ctx.restore()
  }

  private paint(tiles: Tile[]) {
    const { map, canvas } = this, { world } = map
    const ctx = this.base.getContext('2d')!
    const w = canvas.width / world.width, h = canvas.height / world.height
    for (const t of tiles) {
      const cover = world.atlas?.cover[index(world,t)]
      const [r, g, b] = cover==='snow'?[218,228,243]:cover==='oasis'?[67,156,92]:cover==='desert'?[222,169,91]:colors[t.terrain]
      const v = (random(world.seed, t.col, t.row) - 0.5) * 30
      const shade = v + (t.terrain === 'mountain' ? (t.height - 9) * 11 : 0)
      const water = t.terrain === 'water' ? Math.min(0, Math.max(-4, t.elevation)) : 0
      ctx.fillStyle = 'rgb(' + (r + shade) + ',' + (g + shade + water * 7) + ',' + (b + shade + water * 4) + ')'
      ctx.fillRect((t.col + (t.row & 1) * 0.5) * w - 1, t.row * h - 1, w + 1.5, h + 1.5)
    }
    for (const t of tiles) {
      const id = index(world, t), p = map.centers[id]
      const x = p.x / DX * w, y = p.y / DY * h
      if (t.owner !== null) {
        ctx.fillStyle = t.owner === 1 ? '#1460f4bb' : '#ce5134bb'
        ctx.fillRect(x - w / 2, y - h / 2, w + 0.25, h + 0.25)
      }
      const resource = world.resources.get(id)
      if (resource) {
        ctx.fillStyle = resource.kind === 'tree' ? '#16401b69' : '#f5deb095'
        ctx.fillRect(x - 1, y - 0.6, 2, 1.2)
      }
      if (world.barriers.has(id) || world.goods.has(id)) {
        ctx.fillStyle = world.barriers.has(id) ? '#ff5848' : '#ffe799'
        ctx.fillRect(x - 2, y - 2, 4, 4)
      }
    }
    if(map.vision?.fog)for(const t of tiles){
      const id=index(world,t)
      if(map.vision.counts[id])continue
      ctx.fillStyle=map.vision.seen[id]?'rgba(20,35,55,.65)':'#111e2a'
      ctx.fillRect((t.col+(t.row&1)*.5)*w-1,t.row*h-1,w+2,h+2)
    }
    for (const building of world.buildings) {
      const p = map.center(building)
      ctx.beginPath()
      ctx.arc(p.x / DX * w, p.y / DY * h, 6, 0, Math.PI * 2)
      ctx.fillStyle = building.owner === 1 ? '#1154d7' : '#bc3618'
      ctx.fill()
      ctx.lineWidth = 3
      ctx.strokeStyle = '#fff6bf'
      ctx.stroke()
    }
  }

  draw(camera: Camera, overlay?:HTMLCanvasElement) {
    const { canvas, map } = this
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(this.base, 0, 0)
    if(overlay)ctx.drawImage(overlay,0,0,canvas.width,canvas.height)
    if(map.vision?.fog)for(const b of map.world.buildings){
      const p=map.center(b)
      ctx.fillStyle=b.owner===1?'#fff6bf':'#d47564'
      ctx.beginPath();ctx.arc(p.x/map.width*canvas.width,p.y/map.height*canvas.height,5,0,2*Math.PI);ctx.fill()
    }
    if (map.world.atlas && !map.world.buildings.length) {
      map.world.atlas.starts.forEach((p,i)=>{
        const c=map.center(p)
        ctx.fillStyle=i?'#ba512b':'#255ddc'
        ctx.strokeStyle='#fff4a1'
        ctx.lineWidth=3
        ctx.beginPath()
        ctx.arc(c.x*canvas.width/map.width,c.y*canvas.height/map.height,7,0,Math.PI*2)
        ctx.fill();ctx.stroke()
      })
    }
    const b = camera.bounds
    const x = canvas.width / map.width, y = canvas.height / map.height
    ctx.save()
    ctx.shadowColor = '#0a1718'
    ctx.shadowBlur = 6
    ctx.strokeStyle = '#fffce9'
    ctx.lineWidth = 3.5
    ctx.strokeRect(x * b.left, y * b.top, x * (b.right - b.left), y * (b.bottom - b.top))
    ctx.restore()
  }
}
