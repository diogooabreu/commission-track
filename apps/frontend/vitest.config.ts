import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number)
const supportsWebStorageFlag =
  nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 4)

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: false,
    execArgv: supportsWebStorageFlag ? ['--no-experimental-webstorage'] : [],
  },
})
