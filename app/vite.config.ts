import { defineConfig } from 'vitest/config';

// GitHub Pages のサブパスでも動くよう、相対パスで出力する
export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'es2022' },
  test: { include: ['test/**/*.test.ts'] },
});
