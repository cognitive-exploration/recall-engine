import { defineConfig, devices } from '@playwright/test';

// 画面を動かすテスト（e2e/）。ビルド済みの dist/ を vite preview で配信して、スマホの画面サイズで確かめる。
// 先に npm run build しておく（npm run e2e はビルドから行う）。試作版としてビルドしたときは、同じ VITE_CHANNEL を渡す。
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e-results/artifacts',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['json', { outputFile: 'e2e-results/report.json' }]],
  // Android（Chromium）と iPhone（WebKit。Safari と同じエンジン）の両方で確かめる
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 15'] } },
  ],
  use: {
    baseURL: 'http://localhost:4173/',
    serviceWorkers: 'allow',
    locale: 'ja-JP',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
  },
});
