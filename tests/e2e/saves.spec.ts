import { test, expect, chromium, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'

const accept = (page: Page) => page.once('dialog', (d) => void d.accept())
const open = async (page: Page) => {
  await page.locator('#menu').click()
  await expect(page.locator('#save-message')).toContainText('遊戲已暫停')
}
const save = async (page: Page, name: string) => {
  await page.locator('#save-name').fill(name)
  await page.locator('#save-game').click()
  await expect(page.locator('#save-message')).toContainText('已儲存')
  await expect(page.locator('.save-row').first()).toContainText(name)
}

test('手動存檔、跨頁持久化、名單排序、窄螢幕與另一個瀏覽器匯入', async ({ page, baseURL, browser }, info) => {
  test.setTimeout(100000)
  await page.goto('/?seed=240618')
  await page.locator('[data-speed="0"]').click()
  await page.locator('#stock').click()
  await page.locator('#services summary').click()
  await page.locator('#priority-site').selectOption('0')
  await page.locator('#priority-input').selectOption('6')
  await page.locator('#priority-warehouse').selectOption('3')
  await page.locator('#close-stock').click()
  await page.locator('#grid').click()
  await page.locator('#in').click()
  await page.keyboard.press('b')
  await expect(page.locator('#zoom')).not.toHaveText('100%')
  const zoom = await page.locator('#zoom').innerText()
  await open(page)
  await page.locator('#auto-save').selectOption('10')
  await save(page, '山腳下的第一座工坊')
  await save(page, '城鎮中心 · 備料中')
  const rows = page.locator('.save-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.first().locator('img')).toHaveJSProperty('naturalWidth', 240)
  await page.screenshot({ path: info.outputPath('saves.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: info.outputPath('saves-mobile.png') })
  expect(await page.locator('#save-menu').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const downloaded = page.waitForEvent('download')
  await page.locator('#export-save').click()
  const download = await downloaded
  expect(download.suggestedFilename()).toMatch(/\.settlers\.json$/)
  const file = info.outputPath('export.settlers.json')
  await download.saveAs(file)
  await page.reload()
  await open(page)
  await expect(page.locator('#auto-save')).toHaveValue('10')
  await expect(rows).toHaveCount(2)
  await page.locator('#save-name').fill('第二日')
  accept(page)
  await page.locator('#overwrite-save').click()
  await expect(rows.first()).toContainText('第二日')
  await expect(rows).toHaveCount(2)
  page.once('dialog', (d) => void d.dismiss())
  await page.locator('#delete-save').click()
  await expect(rows).toHaveCount(2)
  accept(page)
  await page.locator('#delete-save').click()
  await expect(rows).toHaveCount(1)
  accept(page)
  await page.locator('#new-game').click()
  await expect(page.locator('#world')).not.toHaveAttribute('data-seed', '240618')
  const chrome = [
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].find((p) => existsSync(p))
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  const other = await chromium.launch({
    executablePath: chrome ?? (existsSync(edge) ? edge : undefined),
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const p = await other.newPage({ baseURL })
    await p.goto('/?seed=9')
    await open(p)
    await expect(p.locator('.save-row')).toHaveCount(0)
    await p.locator('#save-file').setInputFiles(file)
    await expect(p.locator('#save-message')).toContainText('已匯入')
    await expect(p.locator('#world')).toHaveAttribute('data-seed', '9')
    accept(p)
    await p.locator('#load-game').click()
    await expect(p.locator('#world')).toHaveAttribute('data-seed', '240618')
    await expect(p.locator('#zoom')).toHaveText(zoom)
    await expect(p.locator('#grid')).toHaveAttribute('aria-pressed', 'true')
    await expect(p.locator('#border')).toHaveAttribute('aria-pressed', 'false')
    await expect(p.locator('#priority-site')).toHaveValue('0')
    await expect(p.locator('#priority-input')).toHaveValue('6')
    await expect(p.locator('#priority-warehouse')).toHaveValue('3')
    await expect(p.locator('[data-speed="0"]')).toHaveAttribute('aria-pressed', 'true')
    console.log(
      'JSON browser transfer',
      browser.version(),
      '→',
      chrome ? 'Chrome' : 'second profile',
      other.version()
    )
  } finally {
    await other.close()
  }
})

test('P 強制中止 IndexedDB 寫入仍可讀取前一份，損壞或未來版本不替換現有世界', async ({ page }) => {
  await page.goto('/?seed=4321')
  await page.locator('[data-speed="0"]').click()
  await open(page)
  await save(page, '先前的備份')
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
      const req = original.apply(this, args)
      if (this.name === 'slots') {
        IDBObjectStore.prototype.put = original
        this.transaction.abort()
      }
      return req
    }
  })
  await page.locator('#save-name').fill('不應存在')
  accept(page)
  await page.locator('#overwrite-save').click()
  await expect(page.locator('#save-message')).toContainText(/失敗|中止/)
  await page.locator('#back-game').click()
  await page.reload()
  await open(page)
  await expect(page.locator('.save-row')).toHaveText(/先前的備份/)
  accept(page)
  await page.locator('#load-game').click()
  await expect(page.locator('[data-speed="0"]')).toHaveAttribute('aria-pressed', 'true')
  await open(page)
  for (const [json, status] of [
    ['{"schemaVersion":200}', '較新'],
    ['{"schemaVersion":1,"checksum":"x"}', '校驗'],
    ['{', 'JSON'],
  ]) {
    await page
      .locator('#save-file')
      .setInputFiles({ name: 'error.json', mimeType: 'application/json', buffer: Buffer.from(json) })
    await expect(page.locator('#save-message')).toContainText(status)
    await expect(page.locator('.save-row')).toHaveCount(1)
  }
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('settlers-reborn')
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction('contents', 'readwrite'),
            table = tx.objectStore('contents'),
            keys = table.getAllKeys()
          keys.onsuccess = () => table.put('{"schemaVersion":1}', keys.result[0])
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.onabort = () => reject(tx.error)
        }
      })
  )
  accept(page)
  await page.locator('#load-game').click()
  await expect(page.locator('#save-message')).toContainText('校驗')
  await expect(page.locator('#world')).toHaveAttribute('data-seed', '4321')
  await page.keyboard.press('Escape')
  await page.locator('[data-speed="2"]').click()
  await expect(page.locator('[data-speed="2"]')).toHaveAttribute('aria-pressed', 'true')
})

test('R、S 快速鍵、人物選取、重複換圖和讀檔後仍只處理一次操作', async ({ page }) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?seed=240618')
  await page.locator('[data-speed="0"]').click()
  await page.locator('#workers').click()
  await page.locator('#next-worker').click()
  const selected = await page.locator('#locate-worker').innerText()
  await page.keyboard.press('Shift+s')
  await expect(page.locator('#notice')).toHaveText('已快速存檔')
  for (let i = 0; i < 4; i++) {
    await page.locator('#random').click()
    await expect(page.locator('#world')).not.toHaveAttribute('data-seed', '240618')
    accept(page)
    await page.keyboard.press('Shift+l')
    await expect(page.locator('#world')).toHaveAttribute('data-seed', '240618')
    await expect(page.locator('#crew-panel')).toBeVisible()
    await expect(page.locator('#locate-worker')).toHaveText(selected)
    await page.keyboard.press('g')
    await expect(page.locator('#grid')).toHaveAttribute('aria-pressed', 'true')
  }
  await page.keyboard.press('m')
  await expect(page.locator('.save-row')).toHaveCount(1)
  await expect(page.locator('.save-row')).toContainText('快速存檔')
  accept(page)
  await page.locator('#quick-save').click()
  await expect(page.locator('#save-message')).toContainText('已快速存檔')
  await expect(page.locator('.save-row')).toHaveCount(1)
  await page.locator('#continue-game').click()
  expect(errors).toEqual([])
})

test('實際遊玩一分鐘自動存檔，4× 遊戲不提早寫入，暫停不計時', async ({ page }) => {
  test.setTimeout(110000)
  await page.goto('/?seed=240618')
  await page.locator('[data-speed="0"]').click()
  await open(page)
  await page.locator('#auto-save').selectOption('1')
  await page.locator('#continue-game').click()
  // Observe IndexedDB commits directly. Do not infer backup success from an animation or a toast.
  const count = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const req = indexedDB.open('settlers-reborn')
          req.onsuccess = () => {
            const db = req.result,
              tx = db.transaction('slots'),
              r = tx.objectStore('slots').count()
            tx.oncomplete = () => {
              db.close()
              resolve(r.result)
            }
            tx.onabort = () => reject(tx.error)
          }
        })
    )
  await page.waitForTimeout(5000)
  await page.locator('[data-speed="4"]').click()
  await page.waitForTimeout(20000)
  expect(await count()).toBe(0)
  await page.waitForTimeout(36500)
  expect(await count()).toBe(0)
  await expect.poll(count, { timeout: 12500 }).toBe(1)
  await open(page)
  await expect(page.locator('.save-row')).toContainText('自動存檔')
  await expect(page.locator('#auto-save')).toHaveValue('1')
})

test('實際 IndexedDB 容量、輪替、並行覆蓋與縮圖失敗', async ({ page }) => {
  test.setTimeout(90000)
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: false,
    cacheDir: 'node_modules/.vite-e2e',
    server: { host: '127.0.0.1', port: 4837, hmr: false },
    plugins: [
      {
        name: 'test-saves',
        transformIndexHtml: {
          order: 'pre',
          handler: (html) => html.replace('/src/main.ts', '/tests/e2e/save-harness.ts'),
        },
      },
    ],
  })
  try {
    await server.listen()
    const error = new Promise<never>((_, reject) => page.on('pageerror', reject))
    await page.goto(server.resolvedUrls!.local[0])
    await Promise.race([
      error,
      page.waitForFunction(() => document.title === 'saves-ok', undefined, { timeout: 65000 }),
    ])
  } finally {
    await server.close()
  }
})
