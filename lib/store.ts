'use client';

import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { NEW_CARD, schedule, type Grade, type SrsState } from './srs';

export interface VocabEntry extends SrsState {
  id: string;
  word: string;
  translation: string;
  sourceLanguage: string;
  targetLanguage: string;
  /** The sentence the word was saved from */
  context: string;
  addedAt: number;
}

export type NewVocabEntry = Pick<
  VocabEntry,
  'word' | 'translation' | 'sourceLanguage' | 'targetLanguage' | 'context'
>;

export interface ReaderDocument {
  id: string;
  title: string;
  content: string;
  sourceLanguage: string;
  sourceUrl?: string;
  addedAt: number;
}

interface State {
  vocab: VocabEntry[];
  documents: ReaderDocument[];
  currentDocId: string | null;
  targetLanguage: string;
  autoSpeak: boolean;

  addVocabEntry: (entry: NewVocabEntry) => void;
  removeVocabEntry: (id: string) => void;
  updateVocabEntry: (id: string, updates: Partial<NewVocabEntry>) => void;
  /** Merge entries saved elsewhere (the browser extension); returns how many were new */
  mergeVocab: (entries: Partial<VocabEntry>[]) => number;
  recordReview: (id: string, grade: Grade) => void;

  addDocument: (doc: Omit<ReaderDocument, 'id' | 'addedAt'>) => ReaderDocument;
  updateDocument: (id: string, updates: Partial<Omit<ReaderDocument, 'id'>>) => void;
  removeDocument: (id: string) => void;
  setCurrentDoc: (id: string | null) => void;
  setTargetLanguage: (lang: string) => void;
  setAutoSpeak: (val: boolean) => void;
}

const newId = (prefix: string) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export const vocabKey = (v: Pick<VocabEntry, 'word' | 'sourceLanguage'>) =>
  `${v.sourceLanguage}:${v.word.trim().toLowerCase()}`;

function makeEntry(entry: NewVocabEntry & Partial<VocabEntry>): VocabEntry {
  const now = Date.now();
  return {
    ...NEW_CARD,
    nextReview: now,
    addedAt: now,
    ...entry,
    id: entry.id ?? newId('w'),
    word: entry.word.trim(),
  };
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      vocab: [],
      documents: [],
      currentDocId: null,
      targetLanguage: 'en',
      autoSpeak: false,

      addVocabEntry: (entry) => {
        const key = vocabKey(entry);
        if (get().vocab.some((v) => vocabKey(v) === key)) return;
        set((s) => ({ vocab: [...s.vocab, makeEntry(entry)] }));
      },

      removeVocabEntry: (id) => set((s) => ({ vocab: s.vocab.filter((v) => v.id !== id) })),

      updateVocabEntry: (id, updates) =>
        set((s) => ({ vocab: s.vocab.map((v) => (v.id === id ? { ...v, ...updates } : v)) })),

      mergeVocab: (entries) => {
        const known = new Set(get().vocab.map(vocabKey));
        const fresh: VocabEntry[] = [];
        for (const e of entries) {
          if (!e.word || !e.translation) continue;
          const entry = makeEntry({
            ...e,
            word: e.word,
            translation: e.translation,
            sourceLanguage: e.sourceLanguage || 'auto',
            targetLanguage: e.targetLanguage || get().targetLanguage,
            context: e.context ?? '',
          });
          const key = vocabKey(entry);
          if (known.has(key)) continue;
          known.add(key);
          fresh.push(entry);
        }
        if (fresh.length) set((s) => ({ vocab: [...s.vocab, ...fresh] }));
        return fresh.length;
      },

      recordReview: (id, grade) =>
        set((s) => ({
          vocab: s.vocab.map((v) => (v.id === id ? { ...v, ...schedule(v, grade) } : v)),
        })),

      addDocument: (doc) => {
        const newDoc: ReaderDocument = { ...doc, id: newId('doc'), addedAt: Date.now() };
        set((s) => ({ documents: [newDoc, ...s.documents], currentDocId: newDoc.id }));
        return newDoc;
      },

      updateDocument: (id, updates) =>
        set((s) => ({ documents: s.documents.map((d) => (d.id === id ? { ...d, ...updates } : d)) })),

      removeDocument: (id) =>
        set((s) => ({
          documents: s.documents.filter((d) => d.id !== id),
          currentDocId: s.currentDocId === id ? null : s.currentDocId,
        })),

      setCurrentDoc: (id) => set({ currentDocId: id }),
      setTargetLanguage: (lang) => set({ targetLanguage: lang }),
      setAutoSpeak: (val) => set({ autoSpeak: val }),
    }),
    {
      name: 'scrollingo-store',
      version: 1,
      // Hydrate after mount (see StoreHydrator) so server and client render the same markup.
      skipHydration: true,
      migrate: (persisted) => persisted as State,
    }
  )
);

/** True once saved data has been loaded from localStorage. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    (cb) => useStore.persist.onFinishHydration(cb),
    () => useStore.persist.hasHydrated(),
    () => false
  );
}
