import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { preview } from 'vite'
import { chromium, expect } from '@playwright/test'

// Run against an already built production dist, with a new, disposable browser profile.
// Forced GC is confined to this diagnostic and never used during timing measurements.
const port = 4845
// Keep the ordinary input path as the default. In the control run only, bypass
// browser text edits without changing the submitted seed or scene transitions.
const directSeed = process.argv.includes('--direct-seed')
const server = await preview({ preview: { host: '127.0.0.1', port, strictPort: true } })
const edge = existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
let browser
try {
  browser = await chromium.launch({
    channel: edge ? 'msedge' : undefined,
    args: ['--enable-unsafe-swiftshader'],
  })
  const viewport = { width: 1280, height: 800 }
  const page = await browser.newPage({ viewport })
  const cdp = await page.context().newCDPSession(page)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('dialog', dialog => dialog.accept())
  await page.goto('http://127.0.0.1:' + port + '/?seed=42')
  const menu = async () => {
    await page.locator('#menu').click()
    await expect(page.locator('#save-message')).toContainText('遊戲已暫停', { timeout: 15000 })
  }
  await menu()
  await page.locator('#save-file').setInputFiles('docs/demo.settlers.json')
  await expect(page.locator('#save-message')).toContainText('已匯入', { timeout: 15000 })
  const samples = []
  for (let cycle = 1; cycle <= 12; cycle++) {
    if (cycle > 1) {
      const seed = page.locator('#seed')
      if (directSeed) await seed.evaluate(el => { el.value = '42' })
      else await seed.fill('42')
      await page.locator('#seed').press('Enter')
      await expect(page.locator('#map-summary')).toContainText('64 × 64 · 42')
      await page.locator('#map-play').click()
      await expect(page.locator('#atlas')).not.toBeVisible()
      await expect(page.locator('#world')).toHaveAttribute('data-seed', '42')
      await menu()
    }
    await page.locator('#load-game').click()
    await expect(page.locator('#world')).toHaveAttribute('data-seed', '240618', { timeout: 15000 })
    await page.locator('[data-speed="0"]').click()
    await expect(page.locator('#worker-count')).toHaveText('30')
    await menu()
    await page.locator('#map-editor').click()
    await expect(page.locator('#map-busy')).toBeHidden()
    await page.locator('#map-plane').click({position:{x:480,y:360}})
    await page.locator('#map-undo').click()
    await page.locator('#map-close').click()
    await expect(page.locator('#atlas')).not.toBeVisible()
    await menu()
    await page.locator('#map-setup').click()
    await expect(page.locator('#map-busy')).toBeHidden()
    await page.locator('#m-size').selectOption('64')
    await page.locator('#map-generate').click()
    await expect(page.locator('#map-summary')).toContainText('64 × 64')
    await page.locator('#map-play').click()
    await expect(page.locator('#atlas')).not.toBeVisible()
    await page.locator('[data-speed="0"]').click()
    await page.waitForTimeout(250)
    await cdp.send('HeapProfiler.collectGarbage')
    const { usedSize, embedderHeapUsedSize } = await cdp.send('Runtime.getHeapUsage')
    const { documents, nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
    samples.push({ cycle, usedSize, embedderHeapUsedSize, documents, nodes, jsEventListeners })
    console.log(cycle, usedSize, nodes, jsEventListeners)
  }
  expect(errors).toEqual([])
  const report = { browser: (edge ? 'Edge ' : 'Chromium ') + browser.version(), viewport, samples }
  const file = directSeed ? 'docs/v010-lifecycle-direct-seed.json' : 'docs/v010-save-lifecycle.json'
  await writeFile(file, JSON.stringify(report, null, 2) + '\n')
  // Compare warm samples so JIT compilation and the first atlas upload do not mask a trend.
  const warm = samples.slice(2)
  expect(new Set(warm.map(s => s.jsEventListeners)).size).toBe(1)
  if (directSeed) expect(warm.at(-1).nodes).toBeLessThanOrEqual(warm[0].nodes + 2)
  const average = group => group.reduce((sum, s) => sum + s.usedSize, 0) / group.length
  expect(average(warm.slice(-3)) - average(warm.slice(0, 3))).toBeLessThan(4 * 1024 * 1024)
} finally {
  await browser?.close()
  await server.close()
}
