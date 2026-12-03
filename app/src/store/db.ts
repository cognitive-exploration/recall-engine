// 端末の中の保存（IndexedDB）。記録は追記だけ（INV-01）。修正・削除の API は持たない。

import { DEFAULT_SETTINGS } from '../engine/params';
import { PRODUCTION_DB } from '../channel';
import type { LogEntry, Settings } from '../engine/types';

const LOG = 'log';
const META = 'meta';

export const EXPORT_FORMAT = 'recall-engine-log/1';

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  exportedAt: string;
  settings: Settings;
  logs: LogEntry[];
}

type Stored = LogEntry & { seq?: number };

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export class Store {
  private constructor(private db: IDBDatabase) {}

  /** name は保存先の名前。試作版は本番と別の名前を渡す（channel.ts の dbName） */
  static async open(name: string = PRODUCTION_DB): Promise<Store> {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      const log = db.createObjectStore(LOG, { keyPath: 'seq', autoIncrement: true });
      log.createIndex('id', 'id', { unique: true });
      db.createObjectStore(META);
    };
    const db = await req(open);
    // 端末の空きが少ないときにブラウザが消さないよう、永続化を頼む（断られても動く）
    navigator.storage?.persist?.().catch(() => undefined);
    return new Store(db);
  }

  /** 記録を時刻の順（同時刻は追記の順）で読む */
  async loadLogs(): Promise<LogEntry[]> {
    const all = (await req(this.db.transaction(LOG).objectStore(LOG).getAll())) as Stored[];
    all.sort((a, b) => a.at - b.at || (a.seq ?? 0) - (b.seq ?? 0));
    return all.map(({ seq: _seq, ...e }) => e as LogEntry);
  }

  async append(...entries: LogEntry[]): Promise<void> {
    const tx = this.db.transaction(LOG, 'readwrite');
    for (const e of entries) tx.objectStore(LOG).add({ ...e });
    await done(tx);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await req(this.db.transaction(META).objectStore(META).get(key))) as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    const tx = this.db.transaction(META, 'readwrite');
    tx.objectStore(META).put(value, key);
    await done(tx);
  }

  async loadSettings(): Promise<Settings> {
    const s = await this.getMeta<Partial<Settings>>('settings');
    return {
      newLimit: s?.newLimit ?? {},
      dailyTarget: s?.dailyTarget ?? DEFAULT_SETTINGS.dailyTarget,
      dayStartHour: s?.dayStartHour ?? DEFAULT_SETTINGS.dayStartHour,
    };
  }

  async saveSettings(s: Settings): Promise<void> {
    await this.setMeta('settings', s);
  }

  async exportAll(): Promise<ExportFile> {
    return {
      format: EXPORT_FORMAT,
      exportedAt: new Date().toISOString(),
      settings: await this.loadSettings(),
      logs: await this.loadLogs(),
    };
  }

  /** 読み込み：まだない記録だけを追記する（既存の記録は変えない）。設定は読み込んだものにする */
  async importFile(file: ExportFile): Promise<number> {
    if (file.format !== EXPORT_FORMAT || !Array.isArray(file.logs)) throw new Error('記録のファイルの形式が違います');
    const have = new Set((await this.loadLogs()).map((e) => e.id));
    const add = file.logs.filter((e) => e && typeof e.id === 'string' && !have.has(e.id));
    if (add.length) await this.append(...add);
    if (file.settings) await this.saveSettings(file.settings);
    return add.length;
  }
}
