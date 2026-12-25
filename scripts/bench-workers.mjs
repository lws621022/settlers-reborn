import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import os from 'node:os'
import { build, preview } from 'vite'
import { chromium } from '@playwright/test'

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const viewport = { width: 1440, height: 900 }
const options = { mode: 'worker-bench', build: { outDir: 'test-results/worker-bench', emptyOutDir: false }, logLevel: 'warn' }
await build(options)
const server = await preview({ ...options, preview: { host: '127.0.0.1', port: 4840, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: existsSync(edge) ? 'msedge' : undefined,
    args: ['--enable-precise-memory-info', '--enable-unsafe-swiftshader'] })
  const report = {
    os: [os.platform(), os.release(), os.arch()].join(' '), cpu: os.cpus()[0].model,
    cores: os.cpus().length, ram: os.totalmem(), node: process.version,
    browser: (existsSync(edge) ? 'Edge ' : 'Chromium ') + browser.version(), viewport,
    scale: 1, warmupMs: 3000, targetMs: 20000, samples: [],
  }
  for (const n of [20, 100, 500, 1000]) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
    await page.goto('http://127.0.0.1:4840/?seed=240618&workers=' + n)
    await page.waitForFunction(() => !!window.workerBenchmark, null, { timeout: 90000 })
    report.gpu = await page.evaluate(() => {
      const gl = document.querySelector('#world').getContext('webgl2') ?? document.querySelector('#world').getContext('webgl')
      const info = gl?.getExtension('WEBGL_debug_renderer_info')
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown'
    })
    const row = await page.evaluate(() => window.workerBenchmark)
    if (errors.length || row.count !== n || !row.cohort.started || !row.counts.arrived) throw Error('Incomplete benchmark ' + n)
    report.samples.push(row)
    console.log(n, row.fps, row.frameMs.p95, row.simulationMs.p95, row.cohort, row.movingAtLeastOnce)
    await page.close()
  }
  const output = process.argv.includes('--regression') ? 'docs/workers-v010-regression.json' : 'docs/workers-benchmark.json'
  await writeFile(output, JSON.stringify(report, null, 2) + '\n')
} finally {
  await browser?.close()
  await server.close()
}
