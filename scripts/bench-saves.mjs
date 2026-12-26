import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { build, preview } from 'vite'
import { chromium } from '@playwright/test'
const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
const viewport = { width: 1440, height: 900 }
const options = { mode: 'save-bench', build: { outDir: 'tmp/save-bench', emptyOutDir: false }, logLevel: 'warn' }
await build(options)
const server = await preview({ ...options, preview: { host: '127.0.0.1', port: 4844, strictPort: true } })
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
  if (mode && !['--scale', '--long'].includes(mode)) throw Error('Use --scale or --long')
  // A partial repeat has its own hardware, date and renderer metadata. Keep the full report intact.
  const path = mode ? 'docs/v011-saves-' + mode.slice(2) + '.json' : 'docs/v011-saves.json'
  const cases =
    mode === '--scale' ? [20, 100, 500, 1000] : mode === '--long' ? ['long'] : ['long', 20, 100, 500, 1000]
  for (const n of cases) {
    const long = n === 'long',
      page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    const error = new Promise((_, reject) => page.on('pageerror', reject))
    page.on('console', (m) => {
      if (/^(minute|checkpoint) /.test(m.text())) console.log(m.text())
    })
    await page.goto('http://127.0.0.1:4844/?seed=240618&workers=' + (long ? '20&long' : n))
    await Promise.race([
      error,
      page.waitForFunction(() => !!window.saveBench, null, { timeout: long ? 2040000 : 120000 }),
    ])
    const result = await page.evaluate(() => window.saveBench)
    if ((!long && result.rows.some((r) => r.count !== n)) || (long && result.wallMs < 1800000))
      throw Error('Incomplete workload')
    report.gpu = await page.evaluate(() => {
      const gl =
        document.querySelector('#world').getContext('webgl2') ??
        document.querySelector('#world').getContext('webgl')
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    })
    report.samples.push(result)
    await writeFile(path, JSON.stringify(report, null, 2) + '\n')
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
