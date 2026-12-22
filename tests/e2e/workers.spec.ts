import { expect, test } from '@playwright/test'
import { createServer } from 'vite'

test('all six atlas rows hold distinct animated walk, idle and work cycles with transparent margins', async ({ page }) => {
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-e2e',
    server: { host: '127.0.0.1', port: 4837, hmr: false },
    plugins: [{ name: 'atlas-only', transformIndexHtml: {
      order: 'pre', handler: html => html.replace('/src/main.ts', '/src/view/worker-art.ts'),
    } }],
  })
  try {
    await server.listen()
    await page.goto(server.resolvedUrls!.local[0])
    const rows = await page.evaluate(async path => {
      const { workerAtlas, frameIndex } = await import(path) as typeof import('../../src/view/worker-art')
      const atlas = workerAtlas('general')
      const source = atlas[0].source.resource as HTMLCanvasElement
      const ctx = source.getContext('2d')!
      return Array.from({ length: 6 }, (_, d) => {
        const frames = Array.from({ length: 18 }, (_, i) => {
          const { x, y, width, height } = atlas[frameIndex(d, i)].frame
          const data = ctx.getImageData(x, y, width, height).data
          let hash = 1, pixels = 0
          for (let k = 3; k < data.length; k += 4) {
            if (!data[k]) continue
            const px = (k >> 2) % width, py = Math.floor((k >> 2) / width)
            if (px === 0 || py === 0 || px === width - 1 || py === height - 1) throw Error('clipped sprite')
            pixels++
            hash = Math.imul(hash ^ k ^ data[k], 16777619)
          }
          if (pixels < 1000) throw Error('empty sprite')
          return hash
        })
        return [frames[0], new Set(frames.slice(0, 8)).size, new Set(frames.slice(8, 12)).size, new Set(frames.slice(12)).size]
      })
    }, '/src/view/worker-art.ts')
    expect(new Set(rows.map(row => row[0])).size).toBe(6)
    for (const [, walk, idle, work] of rows) {
      expect(walk).toBe(8)
      expect(idle).toBeGreaterThan(1)
      expect(work).toBeGreaterThan(2)
    }
  } finally { await server.close() }
})

test('selects a rendered worker, pauses animation, issues an inspection and rebuilds the world', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/?seed=240618')
  const canvas = page.locator('#world')
  await expect(canvas).toHaveAttribute('data-seed', '240618')
  await expect(page.locator('#worker-count')).toHaveText('20')
  await expect(page.locator('#crew-panel')).toBeHidden()
  await expect(page.locator('#debug')).toBeHidden()
  await page.keyboard.press('i')
  await expect(page.locator('#debug')).toBeVisible()
  const speed = (n: number) => page.locator('[data-speed="' + n + '"]')
  await speed(0).click()
  await page.locator('#generate button[type="submit"]').click()
  await expect(page.locator('#notice')).toContainText('工人 20')
  await page.keyboard.press('j')
  // Read in the click task so a later animation frame cannot conceal a stale selection.
  const previous = await page.evaluate(() => {
    document.getElementById('prev-worker')?.click()
    return document.getElementById('locate-worker')?.textContent
  })
  expect(previous).toMatch(/ · 20$/)
  await page.locator('#next-worker').click()
  await page.locator('#locate-worker').click()
  await page.locator('#close-crew').click()
  await page.mouse.click(720, 437)
  await expect(page.locator('#worker-state')).toHaveText('待命')
  await expect(page.locator('#locate-worker')).toHaveText('一般工人 · 1')
  await page.mouse.move(1000, 250)
  const worker = () => page.screenshot({ clip: { x: 703, y: 414, width: 34, height: 43 } })
  const idle = await worker()
  await page.waitForTimeout(250)
  expect((await worker()).equals(idle)).toBe(true)
  await page.locator('#worker-routes').check()
  await page.locator('#worker-spots').check()
  await page.locator('#home').click()
  await page.locator('#assign').click()
  await page.mouse.click(720 - 4 * 54 + 27, 450 + 48 + 3 * 27)
  await speed(1).click()
  await expect(page.locator('#worker-task')).toContainText('檢查石材')
  await expect(page.locator('#worker-state')).toHaveText('執行工作')
  await speed(0).click()
  await page.locator('#worker-debug summary').click()
  await expect(page.locator('#queue')).toContainText('ms')
  await page.mouse.move(1040, 320)
  await page.screenshot({ path: info.outputPath('workers.png') })
  await page.locator('#return').click()
  await speed(2).click()
  await expect(page.locator('#worker-task')).toContainText('返城')
  await page.locator('#cancel-task').click()
  await speed(4).click()
  await expect(page.locator('#worker-task')).not.toContainText('返城')
  await page.locator('#population-count').fill('100')
  await page.locator('#population button').click()
  await expect(page.locator('#worker-count')).toHaveText('100')
  await expect(page).toHaveURL(/workers=100/)
  await page.locator('#workers').click()
  await expect(page.locator('#worker-info')).toBeHidden()
  await expect(speed(4)).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#paths').click()
  await expect(page.locator('#crew-panel')).toBeHidden()
  expect(errors).toEqual([])
})

test('animation changes the live canvas without camera motion, mobile worker controls stay accessible', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?seed=240618')
  const world = page.locator('#world')
  await expect(world).toHaveAttribute('data-center', /,/)
  const camera = await world.getAttribute('data-center')
  const clip = { x: 0, y: 230, width: 390, height: 390 }
  const first = await page.screenshot({ clip })
  await expect.poll(async () => (await page.screenshot({ clip })).equals(first)).toBe(false)
  await expect(world).toHaveAttribute('data-center', camera!)
  await page.locator('#workers').click()
  await page.locator('#prev-worker').click()
  await expect(page.locator('#locate-worker')).toContainText('20')
  await page.locator('#worker-debug summary').click()
  await page.locator('#population-count').scrollIntoViewIfNeeded()
  await expect(page.locator('#population button')).toBeInViewport()
  await page.screenshot({ path: info.outputPath('mobile-workers.png') })
  await page.locator('#close-crew').click()
  await page.setViewportSize({ width: 844, height: 390 })
  await page.locator('#workers').click()
  await page.locator('#next-worker').click()
  await page.locator('#assign').click()
  await expect(page.locator('#assign')).toHaveAttribute('aria-pressed', 'true')
})
