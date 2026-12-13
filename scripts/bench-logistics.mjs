import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { build, preview } from 'vite'
import { chromium } from '@playwright/test'

const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
const viewport = { width: 1440, height: 900 }
const mode = process.argv[2] || 'all'
const suites = {
  endurance: [['endurance', 20]],
  scale: [20, 100, 500, 1000].map(n => ['standard', n]),
  scenarios: [['gate', 100], ['far', 100], ['cut', 20]],
}
if (mode !== 'all' && !Object.hasOwn(suites, mode)) throw Error('Use all, endurance, scale or scenarios')
const options = { mode: 'logistics-bench', build: { outDir: 'tmp/logistics-bench', emptyOutDir: false }, logLevel: 'warn' }
await build(options)
const server = await preview({ ...options, preview: { host: '127.0.0.1', port: 4841, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: edge ? 'msedge' : undefined,
    args: ['--enable-precise-memory-info', '--enable-unsafe-swiftshader'] })
  for (const [suite, cases] of Object.entries(suites)) {
    if (mode !== 'all' && mode !== suite) continue
    const report = { os: [os.platform(), os.release(), os.arch()].join(' '), cpu: os.cpus()[0].model,
      cores: os.cpus().length, ram: os.totalmem(), node: process.version, startedUTC: new Date().toISOString(),
      browser: (edge ? 'Edge ' : 'Chromium ') + browser.version(), viewport, scale: 1, samples: [] }
    for (const [scenario, n] of cases) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
      const errors = []
      page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
      page.on('console', msg => { if (msg.text().startsWith('progress')) console.log(msg.text()) })
      await page.goto('http://127.0.0.1:4841/?seed=240618&workers=' + n + '&scenario=' + scenario)
      await page.waitForFunction(() => !!window.logisticsResult, null, { timeout: scenario === 'endurance' ? 690000 : 130000 })
      report.gpu = await page.evaluate(() => {
        const gl = document.querySelector('#world').getContext('webgl2') ?? document.querySelector('#world').getContext('webgl')
        const info = gl?.getExtension('WEBGL_debug_renderer_info')
        return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'
      })
      const row = await page.evaluate(() => window.logisticsResult)
      if (scenario === 'cut' && (row.transport.completed || row.stockGain || !row.transport.failed)) throw Error('Invalid cut workload')
      if (errors.length || row.count > n || !row.moved || row.ledger.errors || row.wallMs < row.targetMs) throw Error('Invalid measurement')
      console.log(scenario, n, row.fps, row.ticks, row.stock, row.transport, row.ledger.errors)
      report.samples.push(row)
      await page.close()
    }
    await writeFile('docs/v05-logistics-' + suite + '.json', JSON.stringify(report, null, 2) + '\n')
  }
} finally {
  await browser?.close()
  await server.close()
}
