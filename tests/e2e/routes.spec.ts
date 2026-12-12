import { test, expect, type Page } from '@playwright/test'
import { neighbor, type Cell } from '../../src/world/hex'
import { DX, DY } from '../../src/view/projection'

// Known level clearing on the V1 seed. Drive actual pointer coordinates without
// using the engine's picker or pathfinding implementation to predict the result.
const home = { col: 68, row: 56 }
const start = { col: 64, row: 60 }, end = { col: 72, row: 60 }, mid = { col: 68, row: 60 }
const click = (page: Page, p: Cell) => {
  const size = page.viewportSize()!
  return page.mouse.click(size.width / 2 + (p.col - home.col + (p.row & 1) / 2) * DX,
    size.height / 2 + (p.row - home.row) * DY + 48)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/?seed=240618')
  await expect(page.locator('#world')).toHaveAttribute('data-seed', '240618')
  await expect(page.locator('#path-panel')).toBeHidden()
})

test('routes, hits cache, detours and finds a reopened shortcut at fixed camera', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  const canvas = page.locator('#world')
  const center = (await canvas.getAttribute('data-center'))!
  const count = Number(await canvas.getAttribute('data-objects'))
  await page.keyboard.press('p')
  await click(page, start)
  await click(page, end)
  await expect(page.locator('#steps')).toHaveText('8 步')
  await expect(page.locator('#cost')).toHaveText('84')
  await expect(page.locator('#cache')).toHaveText('未命中')
  await expect(page.locator('#expanded')).toHaveText(/^[1-9]\d*$/)
  await expect(page.locator('#duration')).toContainText('ms')
  await page.locator('#retry').click()
  await expect(page.locator('#cache')).toHaveText('命中')
  await expect(page.locator('#expanded')).toHaveText('0')
  await page.locator('[data-tool=barrier]').click()
  await click(page, mid)
  await expect(canvas).toHaveAttribute('data-objects', String(count + 1))
  expect(Number(await page.locator('#cost').textContent())).toBeGreaterThan(84)
  await expect(page.locator('#cache')).toHaveText('未命中')
  await page.mouse.move(1150, 570)
  await page.screenshot({ path: info.outputPath('route.png') })
  await page.locator('#blocked').check()
  await page.screenshot({ path: info.outputPath('blocks.png') })
  await click(page, mid)
  await expect(page.locator('#cost')).toHaveText('84')
  await expect(canvas).toHaveAttribute('data-objects', String(count))
  await expect(canvas).toHaveAttribute('data-center', center)
  await page.locator('#profile').selectOption('carrier')
  await expect(page.locator('#cost')).not.toHaveText('84')
  await click(page, mid)
  await page.locator('#clear-path').click()
  await expect(page.locator('#steps')).toHaveText('—')
  await expect(canvas).toHaveAttribute('data-objects', String(count))
  await expect(canvas).toHaveAttribute('data-revision', '4')
  await page.locator('#close-paths').click()
  await expect(page.locator('#path-panel')).toBeHidden()
  expect(errors).toEqual([])
})

test('distinguishes unreachable, occupied, same-cell, entrance and harvest goals', async ({ page }) => {
  await page.locator('#paths').click()
  await click(page, start)
  await click(page, start)
  await expect(page.locator('#steps')).toHaveText('0 步')
  await expect(page.locator('#cost')).toHaveText('0')
  await click(page, home)
  await expect(page.locator('#path-hint')).toHaveText('終點無法站立')
  await page.locator('#approach').check()
  await expect(page.locator('#path-hint')).toContainText('68, 58 · 工作格')
  await click(page, { col: 64, row: 59 })
  await expect(page.locator('#steps')).toHaveText('0 步')
  await click(page, mid)
  await page.locator('[data-tool=barrier]').click()
  for (let d = 0; d < 6; d++) await click(page, neighbor(mid, d))
  await expect(page.locator('#path-hint')).toHaveText('沒有可通行的路徑')
  await click(page, neighbor(mid, 4))
  await expect(page.locator('#path-panel')).toHaveAttribute('data-status', 'ok')
  await page.locator('#generate button[type=submit]').click()
  await expect(page.locator('#world')).toHaveAttribute('data-revision', '0')
  await expect(page.locator('#steps')).toHaveText('—')
})

test('dragging never places a barrier and portrait layout leaves the map usable', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#paths').click()
  await page.locator('[data-tool=barrier]').click()
  const canvas = page.locator('#world')
  const center = (await canvas.getAttribute('data-center'))!
  await page.mouse.move(190, 580)
  await page.mouse.down()
  await page.mouse.move(100, 560, { steps: 4 })
  await page.mouse.up()
  await expect(canvas).not.toHaveAttribute('data-center', center)
  await expect(canvas).toHaveAttribute('data-revision', '0')
  await page.locator('#home').click()
  await page.locator('[data-tool=start]').click()
  await click(page, { col: 66, row: 58 })
  await click(page, { col: 70, row: 58 })
  await expect(page.locator('#steps')).toHaveText('4 步')
  await page.screenshot({ path: info.outputPath('mobile-paths.png') })
})
