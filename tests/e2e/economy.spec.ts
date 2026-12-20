import { expect, test, type Page } from '@playwright/test'

async function open(page: Page) {
  await page.goto('/?seed=240618')
  await page.locator('[data-speed="0"]').click()
  await page.locator('#economy').click()
  await expect(page.locator('#eco-total')).toHaveText('20')
  await expect(page.locator('#eco-assigned')).toHaveText('18')
  await expect(page.locator('#eco-homes')).toHaveText('0')
}

test('a queued role change waits for play and for the worker to collect the real axe, then resets', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await open(page)
  await expect(page.locator('.job-line')).toHaveCount(19)
  await page.screenshot({ path: info.outputPath('economy.png') })
  await page.locator('#more-forester').click()
  await expect(page.locator('#target-forester')).toHaveValue('4')
  await expect(page.locator('#actual-forester')).toHaveText('3 人')
  await page.locator('[data-eco="goods"]').click()
  await expect(page.locator('#eco-items tr')).toHaveCount(23)
  await expect(page.locator('#flow-iron0')).toHaveText('12')
  await expect(page.locator('#flow-axe0')).toHaveText('1')
  await expect(page.locator('#flow-axe3')).toHaveText('3')
  await page.locator('#flow-bread').selectOption('3')
  await page.locator('[data-speed="4"]').click()
  await expect(page.locator('#flow-axe0')).toHaveText('0', { timeout: 25000 })
  await expect(page.locator('#flow-axe3')).toHaveText('4')
  await page.screenshot({ path: info.outputPath('goods.png') })
  await page.locator('[data-eco="jobs"]').click()
  await expect(page.locator('#actual-forester')).toHaveText('4 人')
  await page.locator('#more-forester').click()
  await expect(page.locator('#eco-short')).toHaveText('1')
  await expect(page.locator('#reason-forester')).toContainText('缺斧頭')
  await page.keyboard.press('Escape')
  await expect(page.locator('#economy-panel')).toBeHidden()
  await page.keyboard.press('e')
  await page.locator('#generate button[type="submit"]').click()
  await expect(page.locator('#economy-panel')).toBeHidden()
  await page.keyboard.press('e')
  await expect(page.locator('#actual-forester')).toHaveText('3 人')
  await expect(page.locator('#eco-short')).toHaveText('0')
  expect(errors).toEqual([])
})

test('portrait economy, priority sync and the new catalog are reachable with touch-sized controls', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await page.screenshot({ path: info.outputPath('economy-portrait.png') })
  await page.locator('[data-eco="goods"]').click()
  await page.locator('#flow-log').selectOption('1')
  await page.locator('#economy-close').click()
  await page.locator('#stock').click()
  await expect(page.locator('#log-priority')).toHaveValue('1')
  await page.locator('#close-stock').click()
  await page.locator('#economy').click()
  await page.locator('[data-eco="plants"]').click()
  await page.locator('#eco-build').click()
  await expect(page.locator('#catalog button')).toHaveCount(23)
  await page.locator('[data-plan="manor"]').scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('buildings-portrait.png') })
  await page.locator('[data-plan="manor"]').click()
  await expect(page.locator('#placing')).toContainText('大型住宅')
  await page.locator('#cancel-plan').click()
  await page.setViewportSize({ width: 844, height: 390 })
  await page.locator('#economy').click()
  await expect(page.locator('#economy-close')).toBeInViewport()
  await page.locator('#economy-close').click()
})

test('build and run a real well, suspend production and change the staffing limit', async ({ page }, info) => {
  test.setTimeout(105000)
  await open(page)
  await page.locator('#build').click()
  await page.locator('[data-plan="well"]').click()
  let placed = false
  for (const [x, y] of [
    [936, 498],
    [882, 552],
    [828, 606],
    [990, 498],
    [909, 471],
    [801, 579],
    [531, 525],
    [504, 498],
    [963, 525],
    [585, 579],
    [855, 525],
    [882, 498],
  ]) {
    await page.mouse.move(x, y)
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    )
    if ((await page.locator('#place-hint').innerText()).includes('可建造')) {
      await page.mouse.click(x, y)
      placed = true
      break
    }
  }
  expect(placed).toBe(true)
  await page.locator('[data-speed="4"]').click()
  await expect(page.locator('#site-state')).toHaveText('已完工', { timeout: 60000 })
  await page.keyboard.press('e')
  await page.locator('[data-eco="plants"]').click()
  await expect(page.locator('#output-2')).toContainText('汲水工 1/1')
  await expect(page.locator('#output-2')).toContainText('成品 水', { timeout: 25000 })
  await page.screenshot({ path: info.outputPath('industries.png') })
  await page.locator('#stop-2').click()
  await expect(page.locator('#status-2')).toHaveText('已暫停')
  await page.locator('#slots-2').selectOption('0')
  await page.locator('#rank-2').selectOption('2')
  await page.locator('#stop-2').click()
  await expect(page.locator('#status-2')).toHaveText('缺工')
  await page.locator('#slots-2').selectOption('1')
  await expect(page.locator('#output-2')).toContainText('汲水工 1/1')
  await expect(page.locator('#rank-2')).toHaveValue('2')
})
