import decks from './generated/decks.json';
import type { Deck } from './engine/types';
import { Store } from './store/db';
import { App } from './ui/app';
import './style.css';

async function main() {
  const root = document.getElementById('app')!;
  try {
    const store = await Store.open();
    await new App(root, store, decks as unknown as Deck[]).init();
  } catch (e) {
    root.innerHTML = `<p class="notice">起動できませんでした：${String((e as Error).message ?? e)}</p>`;
    throw e;
  }
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  }
}

void main();
