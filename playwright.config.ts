import { existsSync } from 'node:fs'
import { defineConfig } from '@playwright/test'

const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:4836',
    viewport: { width: 1440, height: 900 },
    channel: existsSync(edge) ? 'msedge' : undefined,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4836 --strictPort',
    url: 'http://127.0.0.1:4836',
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
