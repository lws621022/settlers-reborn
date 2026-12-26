import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { build, preview } from 'vite'
import { chromium } from '@playwright/test'

const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
const viewport = { width: 1440, height: 900 }
const mode = process.argv[2] || 'all'
const construction = mode === 'construction'
const military = construction && process.argv[3]==='--military'
const economics = mode==='economy'
const suites = economics ? {
  economy: [['village',20],...[20,100,500,1000].map(n=>['crowd',n])],
} : construction ? {
  construction: [['town', 20], ['rebuild', 100], ...[20,100,500,1000].map(n => ['district', n])],
} : {
  endurance: [['endurance', 20]],
  scale: [20, 100, 500, 1000].map(n => ['standard', n]),
  scenarios: [['gate', 100], ['far', 100], ['cut', 20]],
}
if (mode !== 'all' && !Object.hasOwn(suites, mode)) throw Error('Use all, endurance, scale or scenarios')
const options = { mode: economics ? 'economy-bench' : construction ? 'construction-bench' : 'logistics-bench', build: { outDir: economics ? 'tmp/economy-bench' : construction ? 'tmp/construction-bench' : 'tmp/logistics-bench', emptyOutDir: false }, logLevel: 'warn' }
await build(options)
const port = economics ? 4843 : construction ? 4842 : 4841
const server = await preview({ ...options, preview: { host: '127.0.0.1', port, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: edge ? 'msedge' : undefined,
    args: ['--enable-precise-memory-info', '--enable-unsafe-swiftshader'] })
  for (const [suite, cases] of Object.entries(suites)) {
    if (mode !== 'all' && mode !== suite) continue
    const report = { os: [os.platform(), os.release(), os.arch()].join(' '), cpu: os.cpus()[0].model,
      cores: os.cpus().length, ram: os.totalmem(), node: process.version, startedUTC: new Date().toISOString(),
      browser: (edge ? 'Edge ' : 'Chromium ') + browser.version(), viewport, scale: 1, samples: [] }
    const resume = economics && process.argv[3]==='--crowd'
    if (resume) {
      const { readFile }=await import('node:fs/promises')
      const old=JSON.parse(await readFile('docs/economy.json','utf8'))
      if (old.samples[0].scenario!=='village' || old.browser!==report.browser || old.cpu!==report.cpu) throw Error('Missing compatible long run')
      report.samples.push(old.samples[0])
      report.villageStartedUTC=old.villageStartedUTC ?? old.startedUTC
    }
    const districtOnly = construction && process.argv[3]==='--district'
    if (districtOnly) {
      const { readFile } = await import('node:fs/promises')
      const old=JSON.parse(await readFile('docs/v08-construction.json','utf8'))
      if (old.samples[0].scenario!=='town' || old.samples[1].scenario!=='rebuild' ||
        old.browser!==report.browser || old.cpu!==report.cpu) throw Error('Missing compatible construction control')
      report.samples.push(...old.samples.slice(0,2))
      report.townStartedUTC=old.townStartedUTC ?? old.startedUTC
    }
    for (const [scenario, n] of cases) {
      if ((districtOnly || military) && scenario!=='district') continue
      if (resume && scenario==='village') continue
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
      const errors = []
      page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
      page.on('console', msg => { if (msg.text().startsWith('progress')) console.log(msg.text()) })
      await page.goto('http://127.0.0.1:' + port + '/?seed=240618&workers=' + n + '&scenario=' + scenario)
      await page.waitForFunction(() => !!window.logisticsResult, null, { timeout: scenario==='village' ? 1950000 : ['endurance','town'].includes(scenario) ? 690000 : 130000 })
      report.gpu = await page.evaluate(() => {
        const gl = document.querySelector('#world').getContext('webgl2') ?? document.querySelector('#world').getContext('webgl')
        const info = gl?.getExtension('WEBGL_debug_renderer_info')
        return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'
      })
      const row = await page.evaluate(() => window.logisticsResult)
      if (scenario === 'town' && (row.construction.completed < 3 || !row.construction.products.plank
        || row.construction.ports.filter(p => p.port === 'warehouse').length < 2)) throw Error('Incomplete construction cycle')
      if (scenario === 'rebuild' && (!row.construction.cancelled || !row.construction.completed)) throw Error('No rebuild')
      if (scenario === 'cut' && (row.transport.completed || row.stockGain || !row.transport.failed)) throw Error('Invalid cut workload')
      if (errors.length || (row.economy?.initial ?? row.count) > n || row.economy?.populationErrors || !row.moved || row.ledger.errors || row.wallMs < row.targetMs) throw Error('Invalid measurement')
      console.log(scenario, n, row.fps, row.ticks, row.stock, row.transport, row.ledger.errors)
      report.samples.push(row)
      if (economics) {
        await writeFile('docs/economy.json',JSON.stringify(report,null,2)+'\n')
        if (scenario==='village') {
          await page.screenshot({path:'tmp/village.png'})
          if (!(row.economy.added && row.economy.crops.grown && row.economy.crops.reaped &&
            row.economy.receipts.bake && row.economy.receipts.sickle && row.economy.roles.farmer>=2 &&
            row.economy.shortageSampleTicks>0 && row.wallMs>=1800000)) throw Error('Incomplete settlement cycle')
        }
      }
      if (scenario === 'town') await page.screenshot({ path: 'tmp/constructed.png' })
      if (construction) await writeFile(military ? 'docs/v011-district.json' : 'docs/v011-construction.json', JSON.stringify(report, null, 2) + '\n')
      await page.close()
    }
    if (!construction && !economics) await writeFile('docs/v06-logistics-' + suite + '.json', JSON.stringify(report, null, 2) + '\n')
  }
} finally {
  await browser?.close()
  await server.close()
}
