import './ui/main.css'
import { Application } from 'pixi.js'
import settings from './data/world.json'
import { MapSession } from './session'
import { loadArt } from './view/art'
import { byId, notify } from './ui/hud'
import { Controls } from './ui/controls'
import { initIcons } from './ui/icons'
import { PathTool } from './ui/path-tool'
import { WorkerPanel } from './ui/worker-panel'
import workers from './data/workers.json'
import { EconomyPanel } from './ui/economy-panel'
import { ConstructionPanel } from './ui/construction-panel'
import { LogisticsPanel } from './ui/logistics-panel'
import { measure as measureLogistics } from '../scripts/logistics-sample'

const viewport = () => ({ width: innerWidth, height: innerHeight })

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
  const requested = Number(url.searchParams.get('workers'))
  let count = Number.isInteger(requested) && requested > 0 && requested <= workers.maxCount ? requested : workers.count
  let session = new MapSession(seed, textures, viewport(), count)
  let paths = new PathTool(session)
  const stock = new LogisticsPanel(() => session)
  const panel = new WorkerPanel(() => session, n => {
    count = n
    url.searchParams.set('workers', String(n))
    regenerate(session.map.world.seed)
  })
  const build = new ConstructionPanel(() => session)
  const economy = new EconomyPanel(() => session, id => build.open(id))
  app.stage.addChild(session.scene.root)
  let frames = 0, elapsed = 0
  let sampling = false
  function regenerate(seed: number) {
    const previous = session
    session = new MapSession(seed, textures, viewport(), count)
    session.simulation.speed = previous.simulation.speed
    paths.destroy()
    previous.destroy()
    paths = new PathTool(session)
    panel.reset()
    stock.reset()
    build.reset()
    economy.reset()
    app.stage.addChild(session.scene.root)
    url.searchParams.set('seed', String(seed))
    history.replaceState(null, '', url)
    notify('已生成地圖 · 種子 ' + seed + ' · 工人 ' + session.crew.workers.length)
  }
  const controls = new Controls({
    get camera() { return session.camera },
    home: () => session.home(),
    select: p => {
      economy.close()
      if (!byId('path-panel').hidden) paths.select(p)
      else if (panel.choosing) panel.select(p)
      else if (!build.pick(p) && !stock.pick(p)) panel.select(p)
    },
    regenerate,
  })
  window.addEventListener('resize', () => {
    app.renderer.resize(innerWidth, innerHeight)
    session.camera.resize(viewport())
  })
  app.ticker.add(ticker => {
    const seconds = ticker.elapsedMS / 1000
    session.simulation.advance(seconds)
    controls.advance(seconds)
    session.present(canvas, controls.showGrid, controls.showTerritory, controls.cursor)
    paths.update(seconds)
    panel.update(ticker.elapsedMS)
    stock.update(ticker.elapsedMS)
    build.update(ticker.elapsedMS, controls.cursor)
    economy.update(ticker.elapsedMS)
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
  session.scene.workers.update(session.crew, session.camera, 0)
  app.render()
  document.querySelector<HTMLElement>('.hud')!.hidden = false
  byId('loading').hidden = true
  if (import.meta.env.MODE === 'logistics-bench' || import.meta.env.MODE === 'construction-bench' || import.meta.env.MODE === 'economy-bench') measureLogistics(app, session)
  app.start()
  if (import.meta.env.MODE === 'worker-bench') {
    const { measure } = await import('../scripts/worker-sample')
    await measure(app, session)
  }
}

start().catch(error => {
  console.error(error)
  byId('loading').textContent = '地圖載入失敗，請檢查瀏覽器主控台並重新整理。'
})
