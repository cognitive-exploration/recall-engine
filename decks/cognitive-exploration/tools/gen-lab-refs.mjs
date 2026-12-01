#!/usr/bin/env node
// lab の正本から、参照 ID → 表示名 の表を生成する（BR-DK-03）。
//
// 参照先のコミットは deck.json の references.commit に固定してあり（BR-DK-02）、
// lab のリポジトリから `git show <commit>:<path>` でそのコミットの内容を読む。
// lab には書き込まない。生成物 generated/lab-refs.json は手で編集しない。
//
// 使い方：
//   node decks/cognitive-exploration/tools/gen-lab-refs.mjs [lab リポジトリのパス]
// 既定のパスは ~/projects/cognitive-exploration-lab（環境変数 LAB_REPO でも指定できる）。
//
// 写すのは ID と名称（ドロワーの事実は事実の文面）だけで、
// カタログの説明・例は写さない（BR-DK-01、CLAUDE.md）。

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const deckDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(deckDir, 'deck.json'), 'utf8'));
const ref = manifest.references;
const labRepo = process.argv[2] ?? process.env.LAB_REPO ?? join(homedir(), 'projects/cognitive-exploration-lab');

function show(path) {
  return execFileSync('git', ['-C', labRepo, 'show', `${ref.commit}:${path}`], { encoding: 'utf8' });
}
function lsTree(dir) {
  return execFileSync('git', ['-C', labRepo, 'ls-tree', '--name-only', ref.commit, `${dir}/`], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
}
const fullCommit = execFileSync('git', ['-C', labRepo, 'rev-parse', ref.commit], { encoding: 'utf8' }).trim();

// 表の行「| ID | 名称 | ...」から ID と名称だけを取る
function tableNames(text, idPattern) {
  const out = {};
  const re = new RegExp(`^\\|\\s*(${idPattern})\\s*\\|\\s*([^|]+?)\\s*\\|`, 'gm');
  for (const m of text.matchAll(re)) out[m[1]] = { name: m[2] };
  return out;
}

const systems = {};

// 様相 S01–S12・中分類 Snn.mm
systems.S = tableNames(show('spec/catalogs/aspects.md'), 'S\\d{2}(?:\\.\\d{2})?');
// 認知操作 C01–C16・下位パターン Cnn.mm
systems.C = tableNames(show('spec/catalogs/cognitive-operations.md'), 'C\\d{2}(?:\\.\\d{2})?');
// レンチ WR01–WR31（例の列は写さない）
systems.WR = tableNames(show('spec/catalogs/wrenches.md'), 'WR\\d{2}');

// ドロワー DW01–DW09、項目 DWnn.mm、事実 DWnn.mm.kk（lab DEC-045）
const dw = tableNames(show('spec/modules/drawers/drawers.md'), 'DW\\d{2}');
for (const file of lsTree('spec/modules/drawers').filter((f) => /\/dw\d{2}-[^/]+\.md$/.test(f))) {
  const text = show(file);
  let item = null;
  for (const line of text.split('\n')) {
    const h = line.match(/^###\s+(DW\d{2}\.\d{2})\s+(.+?)\s*$/);
    if (h) {
      item = h[1];
      dw[item] = { name: h[2] };
      continue;
    }
    const f = line.match(/^-\s+`(DW\d{2}\.\d{2}\.\d{2})`\s+(.+?)\s*$/);
    if (f && item && f[1].startsWith(item + '.')) {
      dw[f[1]] = { name: dw[item].name, text: f[2] };
    }
  }
}
systems.DW = dw;

const counts = Object.fromEntries(Object.entries(systems).map(([k, v]) => [k, Object.keys(v).length]));
const out = {
  _generated: 'このファイルは tools/gen-lab-refs.mjs が lab の正本から生成した。手で編集しない（BR-DK-03）。',
  source: { system: ref.system, specVersion: ref.specVersion, commit: fullCommit },
  counts,
  systems,
};
const outPath = join(deckDir, 'generated/lab-refs.json');
writeFileSync(outPath, JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${outPath} from ${ref.system}@${fullCommit.slice(0, 7)}`, counts);
