import { index } from '../world/hex'
import type { Deposit } from '../simulation/economy/deposits'
import { Graphics, type Container } from 'pixi.js'
import type { Projection } from './projection'
import type { Camera } from './camera'
import type { WorkerSystem } from '../simulation/workers/system'
import { distance } from '../world/hex'
import cfg from '../data/industry.json'

export class IndustryLayer {
  private effects = new Graphics()
  private byTile?:Map<number,Deposit>
  private *nearby(nodes:Deposit[],camera:Camera) {
    if(nodes.length<1600){yield* nodes;return}
    // Deposit positions are fixed for the lifetime of the playable world.
    this.byTile??=new Map(nodes.map(d=>[d.id,d]))
    for(const t of this.map.visible(camera.bounds,120)){
      const d=this.byTile.get(index(this.map.world,t))
      if(d)yield d
    }
  }
  private key = ''
  constructor(
    private map: Projection,
    layer: Container
  ) {
    this.effects.zIndex = 1e5
    layer.addChild(this.effects)
  }
  update(s: WorkerSystem, camera: Camera) {
    const l = s.logistics
    if (!l?.modern) return
    const t = Math.floor(s.tick / 3),
      key = t + '-' + camera.revision + '-' + s.changes.revision
    if (this.key === key) return
    this.key = key
    const g = this.effects.clear(),
      bounds = camera.bounds
    const visible = (x: number, y: number) =>
      x >= bounds.left - 40 && x <= bounds.right + 40 && y >= bounds.top - 10 && y <= bounds.bottom + 115
    const ink = 0x422922
    const sign = (x: number, y: number, colour: number) => {
      g.moveTo(x, y)
        .lineTo(x, y - 27)
        .stroke({ width: 4, color: ink })
      g.moveTo(x - 1, y - 1)
        .lineTo(x - 1, y - 26)
        .stroke({ width: 1, color: 0xe8ae61 })
      g.roundRect(x - 11, y - 31, 22, 18, 3)
        .fill(0x572f21)
        .stroke({ width: 1.6, color: 0xffd47a })
      if (colour) {
        g.poly([x - 7, y - 21, x - 4, y - 26, x + 2, y - 28, x + 7, y - 22, x + 4, y - 17, x - 5, y - 17])
          .fill(colour)
          .stroke({ width: 1, color: ink })
        g.poly([x - 5, y - 24, x + 2, y - 27, x + 4, y - 24, x, y - 22]).fill({
          color: 0xfff8cf,
          alpha: 0.62,
        })
      } else
        g.moveTo(x - 4, y - 26)
          .lineTo(x + 4, y - 18)
          .moveTo(x + 4, y - 26)
          .lineTo(x - 4, y - 18)
          .stroke({ width: 2, color: 0xedd2ae })
    }
    const { nodes, surveys } = l.industry.state
    for (const d of this.nearby(nodes,camera)) {
      if (s.frontier?.vision.live(d)===false||!d.known) continue
      const { x, y } = this.map.center(d)
      if (!visible(x, y)) continue
      if (d.kind !== 'fish') {
        sign(x, y, d.left ? { coal: 0x26334a, ironOre: 0xef7041, goldOre: 0xffd42c }[d.kind] : 0)
        continue
      }
      if (!d.left) continue
      const beat = t + d.id
      g.ellipse(x, y, 10 + (beat % 8), 4 + (beat % 8) * 0.4).stroke({
        color: 0xc5f6ff,
        width: 1.1,
        alpha: 0.7 - 0.08 * (beat % 8),
      })
      for (let i = 0; i < Math.min(3, d.left); i++) {
        const fx = x + Math.sin(0.29 * beat + i) * 6 + 4 * i - 4,
          fy = y + i * 3 - 3
        g.ellipse(fx, fy, 4, 1.6).fill(0x164e69)
        g.poly([fx - 3, fy, fx - 6, fy - 2, fx - 6, fy + 2]).fill(0x164e69)
        g.ellipse(fx + 1, fy - 0.6, 2.6, 0.7).fill(0xd8fffe)
      }
    }
    for (const o of surveys)
      if (s.frontier?.vision.live(o)!==false&&o.done && !nodes.some((d) => d.kind !== 'fish' && d.known && distance(o, d) <= cfg.probeRadius)) {
        const { x, y } = this.map.center(o)
        if (visible(x, y)) sign(x, y, 0)
      }
    for(const b of this.map.world.buildings)if(b.kind==='expansionOutpost'&&!b.stage&&this.map.vision?.live(b)!==false){
      const p=this.map.center(b)
      if(!visible(p.x,p.y))continue
      const x=p.x,y=p.y-107,wave=Math.sin(t*.51+b.id)*2
      g.poly([x,y,x+13,y-2+wave,x+23,y+1,x+16,y+6+wave,x+22,y+10,x+9,y+8+wave,x,y+9]).fill(0x1974b4).stroke({color:0xffd575,width:1.4})
      g.circle(x+6,y+4,2.1).fill(0xffdf78)
      g.circle(x+16,y+43,3+wave*.4).fill({color:0xffdb76,alpha:.54})
    }
    for (const p of l.production.plants.values()) {
      const b = p.site.building,
        { x, y } = this.map.center(b)
      if (this.map.vision?.live(b)===false||!visible(x, y)) continue
      if (b.kind === 'piggery' && (p.progress || p.product.stock.livestock)) {
        const size = p.product.stock.livestock ? 1 : 0.45 + (0.53 * p.progress) / p.recipe.work
        const px = x - 11 + 5 * Math.sin(t * 0.17),
          py = y - 9 + Math.sin(t * 0.8)
        g.ellipse(px, py + 6, 11 * size, 3 * size).fill({ color: ink, alpha: 0.55 })
        for (const dx of [-6, 4]) g.rect(px + dx * size, py, 2, 7 * size).fill(ink)
        g.ellipse(px, py, 10 * size, 6 * size)
          .fill(0xf9ac8d)
          .stroke({ width: 1, color: ink })
        g.circle(px + 6 * size, py - 2, 5 * size)
          .fill(0xffc4a2)
          .stroke({ color: ink, width: 1 })
        g.ellipse(px + 10 * size, py, 3 * size, 2 * size).fill(0xe4705e)
        g.circle(px + 7 * size, py - 3, 1).fill(ink)
        g.poly([px + 2, py - 5, px, py - 10, px + 6, py - 6]).fill(0xdf806d)
      }
      if (s.tick - p.lastTick > 2 || p.lastTick < 0 || !['armourer', 'smelter'].includes(p.recipe.role))
        continue
      const gold = b.kind === 'goldWorks',
        smith = b.kind === 'armoury'
      const fx = x + (gold ? 2 : smith ? 3 : -4),
        fy = y - 17
      g.circle(fx, fy, 9 + Math.sin(t) * 2).fill({ color: 0xff7e13, alpha: 0.43 })
      for (let i = 0; i < 4; i++) {
        const n = (t + i * 5) % 20
        g.circle(fx + 5 * Math.sin(t * 0.4 + i), fy - n * 0.6, 1.8).fill(0xffef80)
        if (!smith)
          g.circle(
            x + (gold ? -6 : -28) + 0.44 * n + Math.sin(n * 0.4) * 3,
            y - 87 - n * 1.5,
            3 + n * 0.33
          ).fill({ color: 0x544545, alpha: 0.45 - 0.022 * n })
      }
    }
  }
}
