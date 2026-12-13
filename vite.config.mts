import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  base: './',
  plugins: [vue()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'chrome130' },
  test: { include: ['electron/**/*.test.ts', 'src/**/*.test.ts'] },
} as any);
