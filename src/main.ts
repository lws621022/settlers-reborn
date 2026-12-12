import './ui/main.css'
import { Application } from 'pixi.js'
import settings from './data/world.json'
import { generateWorld } from './world/generate'
import { Simulation } from './simulation/systems'
import { Camera } from './view/camera'
import { Projection } from './view/projection'
import { Scene } from './view/scene'
import { loadArt, type Textures } from './view/art'
import { byId, Hud, notify } from './ui/hud'
import { Controls } from './ui/controls'
import { initIcons } from './ui/icons'

const viewport = () => ({ width: innerWidth, height: innerHeight })

function createSession(seed: number, textures: Textures) {
  const world = generateWorld(seed)
  const map = new Projection(world)
  const simulation = new Simulation(world)
  const camera = new Camera(map, viewport())
  const scene = new Scene(map, textures)
  const hud = new Hud(map, textures)
  const home = () => {
    const p = map.center(world.buildings[0])
    camera.move(p.x, p.y - 48)
  }
  home()
  return { map, simulation, camera, scene, hud, home }
}

async function start() {
  initIcons()
  const canvas = byId<HTMLCanvasElement>('world')
  const app = new Application()
  await app.init({
    canvas, ...viewport(), autoStart: false,
    resolution: Math.min(devicePixelRatio, 2),
    preference: ['webgl', 'canvas'], antialias: true, background: '#165587',
  })
  const textures = await loadArt()
  const url = new URL(location.href)
  const raw = url.searchParams.get('seed')
  const seed = raw && /^\d{1,10}$/.test(raw) && Number(raw) <= 0xffffffff ? Number(raw) : settings.defaultSeed
  let session = createSession(seed, textures)
  app.stage.addChild(session.scene.root)
  let lastRevision = -1, frames = 0, elapsed = 0
  let sampling = false
  let previousCursor: typeof controls.cursor
  const controls = new Controls({
    get camera() { return session.camera },
    home: () => session.home(),
    regenerate(seed) {
      const previous = session
      session = createSession(seed, textures)
      previous.scene.destroy()
      app.stage.addChild(session.scene.root)
      url.searchParams.set('seed', String(seed))
      history.replaceState(null, '', url)
      lastRevision = -1
      notify('已生成地圖 · 種子 ' + seed)
    },
  })
  window.addEventListener('resize', () => {
    app.renderer.resize(innerWidth, innerHeight)
    session.camera.resize(viewport())
  })
  app.ticker.add(ticker => {
    const seconds = ticker.elapsedMS / 1000
    const { simulation, scene, camera, map, hud } = session
    simulation.advance(seconds)
    controls.advance(seconds)
    const moved = lastRevision !== camera.revision
    if (moved) {
      scene.update(camera, controls.showGrid, controls.showTerritory)
      hud.update(camera)
      canvas.dataset.objects = String(scene.count)
      canvas.dataset.center = [camera.x, camera.y].map(k => k.toFixed(2)).join(',')
      canvas.dataset.seed = String(map.world.seed)
      lastRevision = camera.revision
    }
    if (moved || previousCursor !== controls.cursor) {
      const t = map.pick(controls.cursor ? camera.worldAt(controls.cursor) : camera)
      scene.highlight(controls.cursor ? t : undefined)
      hud.showTile(t)
      previousCursor = controls.cursor
    }
    // Only count intervals between two game frames, excluding the loading screen.
    if (!sampling) {
      sampling = true
      return
    }
    frames++
    elapsed += seconds
    if (elapsed >= 0.5) {
      byId('fps').textContent = String(Math.round(frames / elapsed))
      elapsed = frames = 0
    }
  })
  // Prepare initial textures, chunks and shaders before measuring frame cadence.
  session.scene.update(session.camera, false, true)
  app.render()
  document.querySelector<HTMLElement>('.hud')!.hidden = false
  byId('loading').hidden = true
  app.start()
}

start().catch(error => {
  console.error(error)
  byId('loading').textContent = '地圖載入失敗，請檢查瀏覽器主控台並重新整理。'
})
