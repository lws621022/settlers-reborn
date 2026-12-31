import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  // Keep concurrent full-world simulations within the available CPU and heap.
  test: { maxWorkers: 2, minWorkers: 1, include: ['tests/unit/**/*.test.ts'] },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        // The save validator can be cached independently of game and renderer changes.
        manualChunks(id) {
          if (id.includes('/node_modules/zod/')) return 'save-validation'
        },
      },
    },
  },
})
