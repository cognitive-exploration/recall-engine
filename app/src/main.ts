import decks from './generated/decks.json';
import type { Deck } from './engine/types';
import { CHANNEL, COMMIT, IS_PREVIEW, channelLabel, dbName, swUrl } from './channel';
import { Store } from './store/db';
import { App } from './ui/app';
import './style.css';

async function main() {
  const root = document.getElementById('app')!;
  if (IS_PREVIEW) markPreview();
  try {
    const store = await Store.open(dbName(CHANNEL));
    await new App(root, store, decks as unknown as Deck[]).init();
  } catch (e) {
    root.innerHTML = `<p class="notice">起動できませんでした：${String((e as Error).message ?? e)}</p>`;
    throw e;
  }
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register(swUrl(CHANNEL)).catch(() => undefined);
  }
}

/** 試作版であることを、画面の帯・タブの名前・ホーム画面の名前で示す */
function markPreview() {
  const label = `試作 ${channelLabel(CHANNEL)}`;
  document.title = `recall ${label}`;
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', `recall ${channelLabel(CHANNEL)}`);
  const bar = document.createElement('div');
  bar.className = 'preview-bar';
  bar.textContent = `${label}${COMMIT ? `（${COMMIT}）` : ''}・記録は本番と別`;
  document.body.prepend(bar);
  document.body.classList.add('is-preview');
}

void main();
