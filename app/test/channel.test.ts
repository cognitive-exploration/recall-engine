import { describe, expect, it } from 'vitest';
import { PRODUCTION_DB, channelLabel, dbName, normalizeChannel, swUrl } from '../src/channel';

describe('配信の系統（本番と試作版の分離）', () => {
  it('本番は従来の保存先と service worker の URL を変えない', () => {
    expect(normalizeChannel(undefined)).toBe('');
    expect(normalizeChannel('  ')).toBe('');
    expect(dbName('')).toBe(PRODUCTION_DB);
    expect(PRODUCTION_DB).toBe('recall-engine');
    expect(swUrl('')).toBe('./sw.js');
  });

  it('試作版は本番と別の保存先を使う', () => {
    expect(dbName('pr-12')).toBe('recall-engine-preview-pr-12');
    expect(dbName('pr-12')).not.toBe(dbName(''));
    expect(dbName('pr-1')).not.toBe(dbName('pr-12'));
    expect(swUrl('pr-12')).toBe('./sw.js?channel=pr-12');
    expect(channelLabel('pr-12')).toBe('PR #12');
    expect(channelLabel('local')).toBe('local');
  });

  it('パスや保存先に使えない系統名は受け付けない', () => {
    expect(normalizeChannel('pr-12')).toBe('pr-12');
    for (const bad of ['PR-12', '../x', 'a b', 'a/b', '-x']) {
      expect(() => normalizeChannel(bad)).toThrow();
    }
  });
});
