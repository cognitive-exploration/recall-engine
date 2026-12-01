// 教材からカードを作る（03 §2.3）。エンジンが使うのは構造の情報だけ（INV-03）。

import { cardKey } from './scheduler';
import type { Card, Deck, Note } from './types';

export function noteKey(deckId: string, noteId: string): string {
  return `${deckId}/${noteId}`;
}

/** ノートがカード型の「作る条件」を満たすとき、カードが一枚できる */
export function cardsOfDeck(deck: Deck): Card[] {
  const cards: Card[] = [];
  for (const note of deck.notes) {
    deck.cardTypes.forEach((ct, typeOrder) => {
      if (!ct.requires.every((f) => note.fields[f] !== undefined)) return;
      const cardId = `${note.id}:${ct.id}`;
      cards.push({
        key: cardKey(deck.id, cardId),
        deckId: deck.id,
        cardId,
        noteKey: noteKey(deck.id, note.id),
        cardTypeId: ct.id,
        noteOrder: note.order,
        typeOrder,
        primaryGroups: deck.primarySystem
          ? (note.groups[deck.primarySystem] ?? []).map((g) => `${deck.primarySystem}:${g}`)
          : [],
      });
    });
  }
  return cards;
}

export interface Catalog {
  decks: Deck[];
  cards: Card[];
  byKey: Map<string, Card>;
  notes: Map<string, Note>;
  deckById: Map<string, Deck>;
}

export function buildCatalog(decks: Deck[]): Catalog {
  const cards = decks.flatMap(cardsOfDeck);
  const notes = new Map<string, Note>();
  for (const d of decks) for (const n of d.notes) notes.set(noteKey(d.id, n.id), n);
  return {
    decks,
    cards,
    byKey: new Map(cards.map((c) => [c.key, c])),
    notes,
    deckById: new Map(decks.map((d) => [d.id, d])),
  };
}

/** グループのキー `系統:グループ ID` の一覧 */
export function groupKeysOf(note: Note): string[] {
  return Object.entries(note.groups).flatMap(([sys, ids]) => ids.map((g) => `${sys}:${g}`));
}
