// 画面を動かすテスト：スマホの画面サイズで、毎日使う流れが通ることを確かめる。
// 撮った画面は e2e-results/shots/ に置き、CI が試作版と一緒に載せて PR に貼る。
import { expect, test, type Page } from '@playwright/test';

const CHANNEL = (process.env.VITE_CHANNEL ?? '').trim();
const SHOTS = 'e2e-results/shots';

async function shot(page: Page, name: string) {
  // 画面は Android の分だけ撮る（PR に並べるのは 1 組でよい）
  if (test.info().project.name !== 'android') return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' });
}

/** 今日の分を最後まで、評価を順に変えながら解く。解いた枚数を返す */
async function finishToday(page: Page): Promise<number> {
  const rates = ['quick', 'slow', 'fail'] as const;
  let n = 0;
  const reveal = page.locator('footer button[data-act="reveal"]');
  const summary = page.locator('section.summary');
  for (; n < 50; n++) {
    // 評価のあとの描画は保存を待ってから行われるので、次のカードかまとめが出るまで待つ
    await expect(reveal.or(summary)).toBeVisible();
    if (await summary.isVisible()) break;
    await reveal.click();
    await page.locator(`button[data-rate="${rates[n % rates.length]}"]`).click();
  }
  return n;
}

test('起動すると今日の分が出る', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.today')).toBeVisible();
  await expect(page.locator('.today-count b')).toHaveText(/^\d+$/);
  if (CHANNEL) {
    await expect(page.locator('.preview-bar')).toBeVisible();
    await expect(page).toHaveTitle(/試作/);
  } else {
    await expect(page.locator('.preview-bar')).toHaveCount(0);
  }
  await shot(page, '01-home');
});

test('今日の分を解き終えて、記録が再読み込みのあとも残る', async ({ page }) => {
  await page.goto('./');
  await page.locator('button[data-act="start"]').click();
  await expect(page.locator('main.card')).toBeVisible();
  await shot(page, '02-card-front');

  await page.locator('footer button[data-act="reveal"]').click();
  await expect(page.locator('button[data-rate="quick"]')).toBeVisible();
  await shot(page, '03-card-back');
  await page.locator('button[data-rate="quick"]').click();

  const rest = await finishToday(page);
  await expect(page.locator('section.summary')).toBeVisible();
  await expect(page.locator('section.summary h2')).toContainText('完了');
  await shot(page, '04-summary');
  const evaluated = Number(await page.locator('section.summary .stats li b').first().textContent());
  expect(evaluated).toBeGreaterThanOrEqual(1 + rest);

  await page.reload();
  await page.locator('button[data-act="settings"]').click();
  const logLine = page.locator('p', { hasText: /記録 \d+ 件/ });
  await expect(logLine).toBeVisible();
  const count = Number((await logLine.textContent())!.match(/記録 (\d+) 件/)![1]);
  expect(count).toBeGreaterThanOrEqual(evaluated);
  await shot(page, '05-settings');
});

test('一度開いたら、オフラインでも開ける', async ({ page, context }) => {
  await page.goto('./');
  await expect(page.locator('.today')).toBeVisible();
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return reg.active?.state;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.today')).toBeVisible();
  // ブラウザのメモリ上のキャッシュではなく、service worker が返したことを確かめる
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await shot(page, '06-offline');
});
