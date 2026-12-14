import { test, expect } from '@playwright/test'
import { createServer } from 'vite'

test('harvesting and building tools and all loads have separate animated six-direction artwork', async ({ page }, info) => {
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-e2e',
    server: { host: '127.0.0.1', port: 4837, hmr: false },
    plugins: [{ name: 'logistics-art', transformIndexHtml: {
      order: 'pre', handler: html => html.replace('/src/main.ts', '/src/view/worker-art.ts'),
    } }],
  })
  try {
    await server.listen()
    await page.goto(server.resolvedUrls!.local[0])
    const checks = await page.evaluate(async path => {
      const { workerAtlas, frameIndex } = await import(path) as typeof import('../../src/view/worker-art')
      const variants = [workerAtlas('forester'), workerAtlas('quarrier'), workerAtlas('porter'),
        workerAtlas('porter', 'log'), workerAtlas('porter', 'stone'), workerAtlas('builder'), workerAtlas('porter', 'plank'),
        ...(['general','planter','farmer','sawyer','waterman','smith','baker','miller'] as const)
          .map(role => workerAtlas(role)),
        ...(['grain','flour','water','bread','iron','axe','pickaxe','shovel','hammer','sickle','saw'] as const)
          .map(kind => workerAtlas('porter',kind))]
      const sheet = document.createElement('canvas')
      sheet.width = 12 * 86
      sheet.height = variants.length * 86
      const ctx = sheet.getContext('2d')!
      ctx.fillStyle = '#557641'
      ctx.fillRect(0, 0, sheet.width, sheet.height)
      document.body.replaceChildren(sheet)
      return variants.map((atlas, v) => {
        const source = atlas[0].source.resource as HTMLCanvasElement
        const pixels = source.getContext('2d')!
        return Array.from({ length: 6 }, (_, d) => {
          const hashes = [0, 4, 12, 15].map((f, j) => {
            const { x, y, width, height } = atlas[frameIndex(d, f)].frame
            if (j === 0 || j === 3) ctx.drawImage(source, x, y, width, height, (d * 2 + Number(j === 3)) * 86, v * 86, 86, 86)
            const data = pixels.getImageData(x, y, width, height).data
            let hash = 1
            for (let i = 0; i < data.length; i += 4) hash = Math.imul(hash ^ data[i] ^ data[i + 3], 16777619)
            return hash
          })
          return hashes
        })
      })
    }, '/src/view/worker-art.ts')
    await page.locator('canvas').screenshot({ path: info.outputPath('professions.png') })
    for (let i = 0; i < 6; i++) {
      expect(new Set(checks.map(atlas => atlas[i][0])).size).toBe(26)
      for (const frames of checks) {
        expect(frames[i][0]).not.toBe(frames[i][1])
        expect(frames[i][2]).not.toBe(frames[i][3])
      }
    }
  } finally { await server.close() }
})

test('real harvest, reservation, cancellation and delivery are reflected in the stock panel', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/?seed=240618')
  await expect(page.locator('#worker-count')).toHaveText('20')
  await expect(page.locator('#stock')).toBeVisible()
  await expect(page.locator('#logistics')).toBeHidden()
  await page.keyboard.press('l')
  await expect(page.locator('#balance-detail')).toBeHidden()
  const roster = page.locator('#roster')
  for (const label of ['一般工人 2 人', '伐木工 3 人', '採石工 3 人', '搬運工 8 人', '建築工 4 人']) {
    await expect(roster).toContainText(label)
  }
  await expect(page.locator('#capacity')).toHaveText('18 / 600')
  await page.locator('#stone-priority').selectOption('3')
  await page.locator('[data-speed="4"]').click()
  await expect(page.locator('#reserved')).not.toHaveText('0')
  await expect(page.locator('#cancel-shipment')).toBeEnabled()
  await page.locator('[data-speed="0"]').click()
  const id = await page.locator('#shipment').inputValue()
  await page.locator('#cancel-shipment').click()
  await expect(page.locator('#notice')).toContainText('取消運輸 #' + id)
  await expect(page.locator('#shipment')).toHaveValue(id)
  await page.locator('[data-speed="4"]').click()
  await expect(page.locator('#shipment')).not.toHaveValue(id)
  await expect(page.locator('#log-stock')).not.toHaveText('0', { timeout: 25000 })
  await expect(page.locator('#stone-stock')).not.toHaveText('0', { timeout: 25000 })
  await page.locator('[data-speed="0"]').click()
  await page.locator('#balance summary').click()
  await expect(page.locator('#balance-state')).toContainText('異常 0 次')
  await expect(page.locator('#balance-detail')).toContainText(/原木.*差額 0.*石材.*差額 0/s)
  await page.mouse.move(1000, 660)
  await page.screenshot({ path: info.outputPath('logistics.png') })
  const stored = await page.locator('#capacity').innerText()
  await page.waitForTimeout(350)
  await expect(page.locator('#capacity')).toHaveText(stored)
  await page.locator('#generate button[type="submit"]').click()
  await expect(page.locator('#log-stock')).toHaveText('0')
  await expect(page.locator('#stone-stock')).toHaveText('0')
  await page.locator('#stock').click()
  await expect(page.locator('#stone-priority')).toHaveValue('2')
  await expect(page.locator('#cancel-shipment')).toBeDisabled()
  await expect(page.locator('#reserved')).toHaveText('0')
  expect(errors).toEqual([])
})

test('warehouse controls remain reachable on a small touch viewport', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?seed=240618')
  await page.locator('#stock').click()
  await page.locator('#log-priority').selectOption('1')
  await page.locator('#balance summary').click()
  await expect(page.locator('#balance-state')).toBeInViewport()
  await page.screenshot({ path: info.outputPath('mobile-logistics.png') })
  await page.locator('#workers').click()
  await expect(page.locator('#logistics')).toBeHidden()
  await page.locator('#close-crew').click()
  await expect(page.locator('#stock')).toBeVisible()
  await page.locator('#paths').click()
  await expect(page.locator('#stock')).toBeHidden()
  await page.locator('#close-paths').click()
  await expect(page.locator('#stock')).toBeVisible()
})
