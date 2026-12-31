import {MilitaryPanel} from './ui/military-panel'
import { TerritoryPanel } from './ui/territory-panel'
import {AtlasPanel} from './ui/atlas-panel'
import type { Game, ViewState } from './save/schema'
import './ui/main.css'
import { SaveMenu } from './ui/save-menu'
import { Application } from 'pixi.js'
import industrial from './data/industry.json'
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
    canvas,
    ...viewport(),
    autoStart: false,
    resolution: Math.min(devicePixelRatio, 2),
    preference: ['webgl', 'canvas'],
    antialias: true,
    background: '#165587',
  })
  const textures = await loadArt()
  const url = new URL(location.href)
  const raw = url.searchParams.get('seed')
  const seed = url.searchParams.has('industry') ? industrial.seed : raw && /^\d{1,10}$/.test(raw) && Number(raw) <= 0xffffffff ? Number(raw) : settings.defaultSeed
  const requested = Number(url.searchParams.get('workers'))
  let count =
    Number.isInteger(requested) && requested > 0 && requested <= workers.maxCount ? requested : workers.count
  let session = new MapSession(seed, textures, viewport(), count)
  let paths = new PathTool(session)
  const stock = new LogisticsPanel(() => session)
  const panel = new WorkerPanel(
    () => session,
    (n) => {
      if (session.map.world.atlas && atlas) {
        controls.release()
        atlas.preview(session.map.world.seed, false, n)
        return
      }
      count = n
      url.searchParams.set('workers', String(n))
      regenerate(session.map.world.seed)
    }
  )
  const territory=new TerritoryPanel(()=>session)
  const build = new ConstructionPanel(() => session)
  const economy = new EconomyPanel(
    () => session,
    (id) => build.open(id)
  )
  app.stage.addChild(session.scene.root)
  let frames = 0,
    elapsed = 0
  let sampling = false
  let frozen = false
  function regenerate(seed: number) {
    const next = new MapSession(seed, textures, viewport(), count)
    next.simulation.speed = session.simulation.speed
    install(next)
    notify('已生成地圖 · 種子 ' + seed + ' · 工人 ' + session.crew.workers.length)
  }
  function install(next: MapSession, view?: ViewState) {
    saves?.reset()
    controls.release()
    const previous = session
    session = next
    paths.destroy()
    previous.destroy()
    byId('path-panel').hidden = true
    paths = new PathTool(session)
    army.reset()
    territory.reset()
    panel.reset()
    stock.reset()
    build.reset()
    economy.reset()
    app.stage.addChild(session.scene.root)
    byId('edition').textContent = session.crew.match?session.crew.military!.data.teams[1].name:session.crew.military?.post(900001)?'雙河邊境':session.map.world.atlas?.mode.free ? '自由建設' : '聚落世界'
    count = session.crew.config.count
    if (view) {
      if (view.grid !== controls.showGrid) byId('grid').click()
      if (view.borders !== controls.showTerritory) byId('border').click()
      if (view.worker) panel.restoreSelection(view.worker)
      if (view.building && session.crew.logistics?.construction.sites.has(view.building)) build.open(view.building)
    }
    if(session.map.world.generatorVersion===3)url.searchParams.set('industry','1')
    else url.searchParams.delete('industry')
    url.searchParams.set('seed', String(session.map.world.seed))
    if (url.searchParams.has('workers') || count !== workers.count) url.searchParams.set('workers', String(count))
    history.replaceState(null, '', url)
  }
  const gameAccess = {
    current: () => session,
    freeze: (value: boolean) => {
      frozen = value
    },
    view: (): ViewState => ({
      x: session.camera.x,
      y: session.camera.y,
      zoom: session.camera.zoom,
      grid: controls.showGrid,
      borders: controls.showTerritory,
      worker: session.scene.workers.selected?.id,
      building: build.selection,
    }),
    thumbnail: () => {
      app.render()
      const image = document.createElement('canvas')
      image.width = 240
      image.height = 144
      const ctx = image.getContext('2d')
      if (!ctx) return
      const scale = Math.max(image.width / canvas.width, image.height / canvas.height)
      const w = canvas.width * scale,
        h = canvas.height * scale
      ctx.drawImage(canvas, (image.width - w) / 2, (image.height - h) / 2, w, h)
      return image.toDataURL('image/jpeg', 0.78)
    },
    load: (game: Game, view?: ViewState) => {
      const next = new MapSession(game.simulation.world.seed, textures, viewport(), game.crew.config.count, game)
      if (view) {
        next.camera.zoomTo(view.zoom)
        next.camera.move(view.x, view.y)
      }
      install(next, view)
    },
    newGame: () => {
      count = workers.count
      regenerate(crypto.getRandomValues(new Uint32Array(1))[0])
    },
  }
  const army=new MilitaryPanel(gameAccess)
  const controls = new Controls({
    get camera() {
      return session.camera
    },
    home: () => session.home(),
    select: (p) => {
      if(territory.pick(p))return
      if(economy.survey.pick(p))return
      economy.close()
      if (!byId('path-panel').hidden) paths.select(p)
      else if (panel.choosing) panel.select(p)
      else if (!build.pick(p) && !stock.pick(p)) panel.select(p)
    },
    regenerate: (seed) => {
      if (session.map.world.atlas && atlas) {
        controls.release()
        atlas.preview(seed)
      } else regenerate(seed)
    },
  })
  const atlas = import.meta.env.MODE.endsWith('-bench') ? undefined : new AtlasPanel(app.stage, textures, gameAccess)
  const saves = import.meta.env.MODE.endsWith('-bench')
    ? undefined
    : new SaveMenu(gameAccess, () => controls.release())
  window.addEventListener('resize', () => {
    app.renderer.resize(innerWidth, innerHeight)
    session.camera.resize(viewport())
  })
  app.ticker.add((ticker) => {
    if (atlas?.active) { atlas.render(); return }
    const seconds = ticker.elapsedMS / 1000
    if (!frozen) session.simulation.advance(seconds)
    if (!frozen) controls.advance(seconds)
    saves?.advance(ticker.elapsedMS)
    session.present(canvas, controls.showGrid, controls.showTerritory, controls.cursor)
    territory.update(ticker.elapsedMS)
    army.update(ticker.elapsedMS)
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
  if (
    import.meta.env.MODE === 'logistics-bench' ||
    import.meta.env.MODE === 'construction-bench' ||
    import.meta.env.MODE === 'economy-bench'
  )
    measureLogistics(app, session)
  if (import.meta.env.MODE === 'save-bench') {
    const { benchmark } = await import('../scripts/save-sample')
    benchmark(gameAccess)
  }
  if(import.meta.env.MODE==='industry-bench'){
    const {measureIndustry}=await import('../scripts/industry-sample')
    measureIndustry(session,gameAccess.freeze)
  }
  if(import.meta.env.MODE==='atlas-bench'){
    const {measureAtlas}=await import('../scripts/atlas-sample')
    measureAtlas(gameAccess)
  }
  if(import.meta.env.MODE==='military-bench'){
    const {measureArmy}=await import('../scripts/military-sample')
    measureArmy(gameAccess)
  }
  if(import.meta.env.MODE==='territory-bench'){
    const {run}=await import('../scripts/territory-sample')
    run(gameAccess,app.renderer)
  }
  app.start()
  if (import.meta.env.MODE === 'worker-bench') {
    const { measure } = await import('../scripts/worker-sample')
    await measure(app, session)
  }
}

start().catch((error) => {
  console.error(error)
  byId('loading').textContent = '地圖載入失敗，請檢查瀏覽器主控台並重新整理。'
})
