// 表示の小道具。教材の中身の意味は解釈しない（参照は表示名に解決するだけ）。

import type { CardTypeDef, Deck, FieldValue } from '../engine/types';

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** 参照 ID を、上位の名前をたどった表示に解決する（例：推論 › 類型推論（ラベリング）） */
export function resolveRef(deck: Deck, system: string, id: string): { path: string; text?: string } {
  const table = deck.refs[system] ?? {};
  const parts = id.split('.');
  const names: string[] = [];
  for (let k = 1; k <= parts.length; k++) {
    const e = table[parts.slice(0, k).join('.')];
    if (e && names[names.length - 1] !== e.name) names.push(e.name);
  }
  return { path: names.length ? names.join(' › ') : '（表示名なし）', text: table[id]?.text };
}

export function renderValue(deck: Deck, fieldName: string, v: FieldValue): string {
  if (v.kind === 'text') return `<div class="fv-text">${esc(v.text).replace(/\n/g, '<br>')}</div>`;
  const sys = deck.fields.find((f) => f.name === fieldName)?.system ?? '';
  return v.ids
    .map((id) => {
      const r = resolveRef(deck, sys, id);
      return `<div class="fv-ref"><span class="ref-id">${esc(id)}</span> <span class="ref-name">${esc(r.path)}</span>${
        r.text ? `<div class="ref-text">${esc(r.text)}</div>` : ''
      }</div>`;
    })
    .join('');
}

export function renderFields(deck: Deck, fields: Record<string, FieldValue>, names: string[], cls = ''): string {
  return names
    .filter((n) => fields[n])
    .map(
      (n) => `<div class="field ${cls}"><div class="field-name">${esc(n)}</div>${renderValue(deck, n, fields[n])}</div>`,
    )
    .join('');
}

/** BR-MD-05：裏の性質の表示 */
export function answerKindNote(ct: CardTypeDef): string {
  if (ct.answerKind === '正解') return '';
  const what = ct.answerKind === '一例' ? '一例' : '代表的な例';
  return `<p class="kind-note">これは<b>${what}</b>です。正解ではありません。違っていても、妥当な答えを思い出せたなら「出なかった」にはしません。</p>`;
}

export function fmtMinutes(sec: number): string {
  const m = Math.max(1, Math.round(sec / 60));
  return `約 ${m} 分`;
}
