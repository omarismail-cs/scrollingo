'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, Search, SortAsc, SortDesc, Trash2 } from 'lucide-react';
import { useHydrated, useStore, type VocabEntry } from '@/lib/store';
import { getLanguageName } from '@/lib/languages';

type SortKey = 'addedAt' | 'word' | 'nextReview';

const DAY = 86_400_000;

export default function VocabularyPage() {
  const hydrated = useHydrated();
  const vocab = useStore((s) => s.vocab);
  const removeVocabEntry = useStore((s) => s.removeVocabEntry);
  const updateVocabEntry = useStore((s) => s.updateVocabEntry);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('addedAt');
  const [sortAsc, setSortAsc] = useState(false);
  const [now] = useState(Date.now);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const dir = sortAsc ? 1 : -1;
    return vocab
      .filter((v) => !q || v.word.toLowerCase().includes(q) || v.translation.toLowerCase().includes(q))
      .sort((a, b) => {
        const av = sortKey === 'word' ? a.word.toLowerCase() : a[sortKey];
        const bv = sortKey === 'word' ? b.word.toLowerCase() : b[sortKey];
        return av < bv ? -dir : av > bv ? dir : 0;
      });
  }, [vocab, query, sortKey, sortAsc]);

  if (!hydrated) return null;

  if (vocab.length === 0) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-57px)] max-w-md flex-col justify-center px-6">
        <h2 className="mb-3 font-serif text-3xl font-semibold">No words yet</h2>
        <p className="mb-7 leading-relaxed text-pencil">Every word you look up while reading lands here, with the sentence you found it in.</p>
        <Link href="/reader" className="self-start rounded-lg bg-ink px-5 py-2.5 text-sm font-semibold text-paper hover:bg-blue">
          Start reading
        </Link>
      </div>
    );
  }

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(key !== 'addedAt');
    }
  };
  const sortProps = { sortKey, sortAsc, onSort: toggleSort };

  return (
    <div className="mx-auto max-w-4xl px-6 py-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold">Your words</h1>
          <p className="mt-0.5 text-sm text-pencil">
            {vocab.length} saved. Click a translation to change it.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => exportCsv(vocab)}
            title="Export as CSV (works with Anki)"
            className="inline-flex items-center gap-2 rounded-lg border border-rule bg-sheet px-4 py-2 text-sm font-medium hover:bg-wash"
          >
            <Download size={15} /> Export CSV
          </button>
          <Link
            href="/flashcards"
            className="inline-flex items-center gap-2 rounded-lg bg-ink px-4 py-2 text-sm font-medium text-paper hover:bg-blue"
          >
            Review
          </Link>
        </div>
      </div>

      <div className="relative mb-4">
        <Search size={14} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-pencil" />
        <input
          type="text"
          placeholder="Search words or translations…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-lg border border-rule bg-sheet py-2.5 pl-9 pr-4 text-sm outline-none focus:border-blue"
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-rule">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-rule bg-sheet text-left text-pencil">
              <th className="px-4 py-3 font-medium"><SortHeader k="word" label="Word" {...sortProps} /></th>
              <th className="px-4 py-3 font-medium">Translation</th>
              <th className="hidden px-4 py-3 font-medium lg:table-cell">Context</th>
              <th className="hidden px-4 py-3 font-medium md:table-cell"><SortHeader k="nextReview" label="Next review" {...sortProps} /></th>
              <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-pencil">
                  No results for “{query}”
                </td>
              </tr>
            ) : (
              rows.map((entry) => {
                const due = entry.nextReview <= now;
                return (
                  <tr key={entry.id} className="border-b border-rule last:border-0 bg-sheet">
                    <td className="px-4 py-3">
                      <div className="font-serif text-[17px] font-semibold">{entry.word}</div>
                      <div className="text-[11px] text-pencil">{getLanguageName(entry.sourceLanguage)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <EditableText
                        value={entry.translation}
                        onSave={(translation) => updateVocabEntry(entry.id, { translation })}
                      />
                    </td>
                    <td className="hidden max-w-xs truncate px-4 py-3 font-serif text-sm italic text-pencil lg:table-cell" title={entry.context}>
                      {entry.context}
                    </td>
                    <td className="hidden px-4 py-3 md:table-cell">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          due ? 'bg-marker-soft text-ink' : 'text-pencil'
                        }`}
                      >
                        {due ? 'Due now' : `In ${Math.ceil((entry.nextReview - now) / DAY)} days`}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => removeVocabEntry(entry.id)}
                        className="rounded p-1 text-pencil hover:text-red"
                        title="Remove"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SortHeader({ k, label, sortKey, sortAsc, onSort }: {
  k: SortKey; label: string; sortKey: SortKey; sortAsc: boolean; onSort: (k: SortKey) => void;
}) {
  const Icon = sortAsc ? SortAsc : SortDesc;
  return (
    <button onClick={() => onSort(k)} className="flex items-center gap-1 hover:text-ink">
      {label} {sortKey === k && <Icon size={12} />}
    </button>
  );
}

function EditableText({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);

  if (draft === null) {
    return (
      <button onClick={() => setDraft(value)} className="text-left font-medium text-blue hover:underline">
        {value}
      </button>
    );
  }

  const commit = () => {
    if (draft.trim() && draft.trim() !== value) onSave(draft.trim());
    setDraft(null);
  };
  return (
    <input
      autoFocus
      onFocus={(e) => e.target.select()}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') setDraft(null);
      }}
      className="w-full rounded border border-blue bg-wash px-2 py-1 text-sm outline-none"
    />
  );
}

function exportCsv(vocab: VocabEntry[]) {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [
    ['word', 'translation', 'context', 'source_language', 'target_language'].join(','),
    ...vocab.map((v) => [v.word, v.translation, v.context, v.sourceLanguage, v.targetLanguage].map(esc).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'scrollingo-vocabulary.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}
