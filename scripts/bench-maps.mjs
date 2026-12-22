import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { build, preview } from 'vite'
import { chromium } from '@playwright/test'
const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
const viewport = { width: 1440, height: 900 }
const options = {
  mode: 'atlas-bench',
  build: { outDir: 'tmp/atlas-bench', emptyOutDir: false },
  logLevel: 'warn',
}
await build(options)
const server = await preview({ ...options, preview: { host: '127.0.0.1', port: 4849, strictPort: true } })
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
  const mode = process.argv[2] ?? '--sizes'
  if (!['--sizes', '--long', '--scale', '--sparse', '--smoke'].includes(mode)) throw Error('Unknown test')
  const long = mode === '--long'
  const path = mode === '--smoke' ? 'tmp/atlas-smoke.json' : 'docs/maps-' + mode.slice(2) + '.json'
  for (const n of mode === '--scale'
    ? [20, 100, 500, 1000]
    : mode === '--sizes'
      ? [64, 128, 256, 512]
      : mode === '--sparse'
        ? [1000]
        : [20]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    const size = mode === '--sizes' ? n : 256
    const requested = mode === '--sizes' ? 20 : n
    const error = new Promise((_, reject) => page.on('pageerror', reject))
    page.on('console', (m) => {
      if (m.type() === 'error' || m.text().startsWith('minute')) console.log(m.text())
    })
    await page.goto('http://127.0.0.1:4849/?size=' + size + '&count=' + requested + '&mode=' + mode.slice(2))
    await Promise.race([
      error,
      page.waitForFunction(() => !!window.atlasBench, null, { timeout: long ? 2160000 : 180000 }),
    ])
    const result = await page.evaluate(() => window.atlasBench)
    if ((long && result.wallMs < 1800000) || result.populationErrors || result.balanceErrors)
      throw Error('Incomplete workload')
    report.gpu = await page.evaluate(() => {
      const gl =
        document.querySelector('#world').getContext('webgl2') ??
        document.querySelector('#world').getContext('webgl')
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    })
    console.log('Verified', n, result.initial, result.ticks, result.buildings, result.deliveries, result.fps)
    if (long) await page.screenshot({ path: 'docs/atlas-town.png' })
    report.samples.push({ ...result, requested })
    await writeFile(path, JSON.stringify(report, null, 2) + '\n')
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
