import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { build, preview } from 'vite'
import { chromium } from '@playwright/test'
const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
const viewport = { width: 1440, height: 900 }
const options = {
  mode: 'industry-bench',
  build: { outDir: 'tmp/industry-bench', emptyOutDir: false },
  logLevel: 'warn',
}
await build(options)
const server = await preview({ ...options, preview: { host: '127.0.0.1', port: 4848, strictPort: true } })
let browser
try {
  browser = await chromium.launch({
    channel: edge ? 'msedge' : undefined,
    args: ['--enable-precise-memory-info', '--enable-unsafe-swiftshader'],
  })
  const report = {
    os: [os.platform(), os.release(), os.arch()].join(' '),
    cpu: os.cpus()[0].model,
    ram: os.totalmem(),
    browser: (edge ? 'Edge ' : 'Chromium ') + browser.version(),
    node: process.version,
    viewport,
    startedUTC: new Date().toISOString(),
    samples: [],
  }
  const mode = process.argv[2]
  if (mode && !['--scale', '--long', '--district'].includes(mode)) throw Error('Use --scale, --district or --long')
  const district = mode === '--district'
  const cases =
    district ? [100,500,1000] : mode === '--scale' ? [20, 100, 500, 1000] : mode === '--long' ? ['long'] : ['long', 20, 100, 500, 1000]
  for (const n of cases) {
    const path = district ? 'docs/industry-district.json' : n === 'long' ? 'docs/industry-long.json' : 'docs/industry-scale.json'
    if (n === 20) report.samples = []
    const long = n === 'long',
      page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    const error = new Promise((_, reject) => page.on('pageerror', reject))
    page.on('console', (m) => {
      if (/^(minute|timing) /.test(m.text())) console.log(m.text())
    })
    await page.goto('http://127.0.0.1:4848/?industry=1&workers=' + (long ? '20&long' : n) + (district ? '&district' : ''))
    await Promise.race([
      error,
      page.waitForFunction(() => !!window.industryBench, null, { timeout: long ? 2160000 : 180000 }),
    ])
    const result = await page.evaluate(() => window.industryBench)
    if ((long && result.wallMs < 1800000) || result.populationErrors || result.balanceErrors)
      throw Error('Incomplete workload')
    report.gpu = await page.evaluate(() => {
      const gl =
        document.querySelector('#world').getContext('webgl2') ??
        document.querySelector('#world').getContext('webgl')
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    })
    console.log('Verified', n, result.initial, result.ticks, result.buildings, result.deliveries, result.fps)
    if (long) await page.screenshot({ path: 'tmp/industry-town.png' })
    report.samples.push({ ...result, requested: n === 'long' ? 20 : n })
    await writeFile(path, JSON.stringify(report, null, 2) + '\n')
    if (
      long &&
      [
        'plank',
        'bread',
        'fish',
        'livestock',
        'meat',
        'ironOre',
        'coal',
        'goldOre',
        'iron',
        'gold',
        'sword',
        'bow',
        'pickaxe',
      ].some((k) => !result.ledger.processed[k])
    )
      throw Error('Incomplete production chain')
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
