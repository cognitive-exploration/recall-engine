#!/usr/bin/env node
// decks/<教材 ID>/ の deck.json・ノート・参照の表から、アプリが読む教材データを作る。
// 出力：app/src/generated/decks.json（生成物。コミットしない）
//
// 参照の ID がすべて参照の表に存在することを確かめる（BR-DK-04）。見つからなければ失敗する。

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const decksDir = join(appDir, '..', 'decks');

function fail(msg) {
  console.error(`build-decks: ${msg}`);
  process.exit(1);
}

/** md-note-tables：「### <ノート ID>」の下の「| フィールド | 値 |」の表 */
function parseMdNoteTables(text) {
  const notes = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const h = line.match(/^###\s+(\S+)\s*$/);
    if (h) {
      cur = { id: h[1], rows: {} };
      notes.push(cur);
      continue;
    }
    if (!cur) continue;
    const r = line.match(/^\|\s*(.+?)\s*\|\s*(.*?)\s*\|\s*$/);
    if (!r || /^-+$/.test(r[1]) || r[1] === 'フィールド') continue;
    cur.rows[r[1]] = r[2];
  }
  return notes;
}

function buildDeck(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'deck.json'), 'utf8'));
  const refsTable = manifest.references?.table
    ? JSON.parse(readFileSync(join(dir, manifest.references.table), 'utf8'))
    : { systems: {} };
  const refs = refsTable.systems;
  if (manifest.notes.format !== 'md-note-tables') fail(`${manifest.id}: 未対応のノート形式 ${manifest.notes.format}`);
  const raw = parseMdNoteTables(readFileSync(join(dir, manifest.notes.file), 'utf8'));
  const fieldDefs = Object.fromEntries(manifest.fields.map((f) => [f.name, f]));

  const seen = new Set();
  const notes = raw.map((n, i) => {
    if (seen.has(n.id)) fail(`${manifest.id}: ノート ID が重複しています: ${n.id}`);
    seen.add(n.id);
    const fields = {};
    for (const [name, value] of Object.entries(n.rows)) {
      if (name === '前提') continue;
      const def = fieldDefs[name];
      if (!def) fail(`${manifest.id}/${n.id}: 未定義のフィールド ${name}`);
      if (value === '') continue;
      if (def.type === 'ref' || def.type === 'list') {
        const ids = [...value.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
        if (def.type === 'ref' && def.system) {
          for (const id of ids) {
            if (!refs[def.system]?.[id]) fail(`${manifest.id}/${n.id}: 参照 ${id} が参照の表（${def.system}）にありません（BR-DK-04）`);
          }
        }
        if (ids.length) fields[name] = { kind: 'ref', ids };
      } else {
        fields[name] = { kind: 'text', text: value.replace(/<br\s*\/?>/g, '\n').trim() };
      }
    }
    const groups = {};
    for (const gs of manifest.groupSystems) {
      const v = fields[gs.field];
      if (!v || v.kind !== 'ref') continue;
      const re = new RegExp(gs.pattern);
      groups[gs.name] = [...new Set(v.ids.map((id) => id.match(re)?.[0]).filter(Boolean))];
    }
    const prereq = n.rows['前提'] ? [...n.rows['前提'].matchAll(/`([^`]+)`/g)].map((m) => m[1]) : [];
    return { id: n.id, order: i + 1, fields, groups, prereq };
  });

  // 系統ごとのグループの一覧（地図の軸・進捗に使う）
  const groupCatalog = {};
  for (const gs of manifest.groupSystems) {
    const sys = fieldDefs[gs.field]?.system;
    const full = new RegExp(`${gs.pattern}$`);
    groupCatalog[gs.name] = Object.entries(refs[sys] ?? {})
      .filter(([id]) => full.test(id))
      .map(([id, e]) => ({ id, name: e.name }));
  }

  // 使う参照だけを残す（アプリを軽くする）。グループ名は groupCatalog に入っている
  const usedRefs = {};
  for (const n of notes)
    for (const [name, v] of Object.entries(n.fields)) {
      if (v.kind !== 'ref') continue;
      const sys = fieldDefs[name].system;
      for (const id of v.ids) {
        // 上位の ID（「.」で区切った前の部分）も、階層の表示のために残す
        const parts = id.split('.');
        for (let k = 1; k <= parts.length; k++) {
          const a = parts.slice(0, k).join('.');
          if (refs[sys][a]) (usedRefs[sys] ??= {})[a] = refs[sys][a];
        }
      }
    }

  return {
    id: manifest.id,
    version: manifest.version,
    name: manifest.name,
    description: manifest.description,
    references: manifest.references
      ? { ...manifest.references, commit: refsTable.source?.commit ?? manifest.references.commit }
      : undefined,
    fields: manifest.fields,
    cardTypes: manifest.cardTypes,
    groupSystems: manifest.groupSystems,
    primarySystem: manifest.primarySystem,
    map: manifest.map,
    groupCatalog,
    refs: usedRefs,
    notes,
  };
}

const decks = readdirSync(decksDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(decksDir, d.name, 'deck.json')))
  .map((d) => buildDeck(join(decksDir, d.name)));

const outDir = join(appDir, 'src/generated');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'decks.json'), JSON.stringify(decks));
console.log(`build-decks: ${decks.map((d) => `${d.id}@${d.version}（ノート ${d.notes.length}）`).join(', ')}`);
