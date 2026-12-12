import { expect, test } from '@playwright/test'
import { createServer } from 'vite'
import type { Inspection } from './world-harness'

test('reflects local changes without moving camera and reuses unaffected terrain', async ({ page }) => {
  const server = await createServer({
    configFile: false, cacheDir: 'node_modules/.vite-e2e',
    server: { host: '127.0.0.1', port: 4837, hmr: false },
    plugins: [{ name: 'test-world', transformIndexHtml: {
      order: 'pre', handler: html => html.replace('/src/main.ts', '/tests/e2e/world-harness.ts'),
    } }],
  })
  try {
    await server.listen()
    await page.setViewportSize({ width: 1100, height: 720 })
    page.on('pageerror', error => console.error(error.message))
    await page.goto(server.resolvedUrls!.local[0])
    await page.waitForFunction(() => 'inspectChange' in window, undefined, { timeout: 15000 })
    const inspect = (action?: string) => page.evaluate(async key => {
      const { inspectChange } = window as unknown as { inspectChange(key?: string): Inspection }
      const { mini, image, ...values } = inspectChange(key)
      async function hash(value: string) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
        return [...new Uint8Array(digest)].join('.')
      }
      return { ...values, mini: await hash(mini), image: await hash(image) }
    }, action)
    const initial = await inspect()
    const tree = await inspect('tree')
    expect(tree.count).toBe(initial.count + 1)
    expect(tree.image).not.toBe(initial.image)
    expect(tree.mini).not.toBe(initial.mini)
    const stone = await inspect('stone')
    expect(stone.amount).toBe(120)
    expect(stone.image).not.toBe(tree.image)
    const removed = await inspect('harvest')
    expect(removed.image).toBe(initial.image)
    expect(removed.mini).toBe(initial.mini)
    expect((await inspect('pile')).count).toBe(initial.count + 1)
    expect((await inspect('pickup')).image).toBe(initial.image)
    const neutral = await inspect('release')
    expect(neutral.owner).toBe('無主地')
    expect(neutral.mini).not.toBe(initial.mini)
    expect(neutral.image).not.toBe(initial.image)
    expect((await inspect('claim')).owner).toBe('我方領土')
    const cut = await inspect('dig')
    expect(cut.y).toBeGreaterThan(initial.y)
    expect(cut.height).toBe('1.5 m')
    expect(cut.reused).toBeGreaterThan(0)
    expect(cut.reused).toBeLessThan(cut.chunks)
    expect(cut.image).not.toBe(initial.image)
    const level = await inspect('restore')
    expect(level.y).toBe(initial.y)
    expect(level.mini).toBe(initial.mini)
    const demolished = await inspect('demolish')
    expect(demolished.label).toBe(false)
    expect(demolished.count).toBe(initial.count - 1)
    expect(demolished.mini).not.toBe(initial.mini)
    const restored = await inspect('rebuild')
    expect(restored).toMatchObject({ center: initial.center, label: true, count: initial.count,
      mini: initial.mini, revision: 11 })
  } finally {
    await server.close()
  }
})
