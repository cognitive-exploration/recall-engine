// 配信の系統。本番（空）と、PR ごとの試作版（例：pr-12）を分ける。
// 試作版は本番と同じオリジンに置くので、保存先とキャッシュを分けて、本番の学習記録に触れないようにする。

export const PRODUCTION_DB = 'recall-engine';

/** 系統名は英小文字・数字・ハイフンだけを許す（保存先やパスに使うため） */
export function normalizeChannel(raw: string | undefined): string {
  const c = (raw ?? '').trim();
  if (c === '') return '';
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(c)) throw new Error(`系統名が不正です：${c}`);
  return c;
}

/** IndexedDB の名前。本番は従来の名前のまま変えない */
export function dbName(channel: string): string {
  return channel ? `${PRODUCTION_DB}-preview-${channel}` : PRODUCTION_DB;
}

/** service worker の URL。本番は従来の URL のまま変えない（登録し直しを起こさない） */
export function swUrl(channel: string): string {
  return channel ? `./sw.js?channel=${encodeURIComponent(channel)}` : './sw.js';
}

/** 試作版の表示名（例：pr-12 → PR #12） */
export function channelLabel(channel: string): string {
  const m = /^pr-(\d+)$/.exec(channel);
  return m ? `PR #${m[1]}` : channel;
}

export const CHANNEL = normalizeChannel(import.meta.env.VITE_CHANNEL);
export const COMMIT = (import.meta.env.VITE_COMMIT ?? '').slice(0, 7);
export const IS_PREVIEW = CHANNEL !== '';
