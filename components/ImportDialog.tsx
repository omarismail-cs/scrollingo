'use client';

import { useState } from 'react';
import { Link2, Loader2, Type } from 'lucide-react';
import { LANGUAGES, isSupportedLanguage } from '@/lib/languages';
import { useStore } from '@/lib/store';

type Mode = 'paste' | 'url';

const input = 'w-full rounded-lg border border-rule bg-paper px-3 py-2 text-sm text-ink outline-none focus:border-blue';
const label = 'mb-1.5 block text-sm font-medium';

export default function ImportDialog({ onClose }: { onClose: () => void }) {
  const addDocument = useStore((s) => s.addDocument);
  const [mode, setMode] = useState<Mode>('paste');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [url, setUrl] = useState('');
  const [language, setLanguage] = useState('auto');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const importPasted = () => {
    if (!content.trim()) return;
    addDocument({ title: title.trim() || content.trim().slice(0, 40), content: content.trim(), sourceLanguage: language });
    onClose();
  };

  const importUrl = async () => {
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/extract?${new URLSearchParams({ url: url.trim() })}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Import failed');
      const detected = data.language && isSupportedLanguage(data.language) ? data.language : 'auto';
      addDocument({
        title: title.trim() || data.title,
        content: data.content,
        sourceLanguage: language === 'auto' ? detected : language,
        sourceUrl: data.url,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-lg rounded-xl border border-rule bg-sheet p-6 shadow-[0_24px_60px_-20px_rgba(25,28,46,0.45)]">
        <h2 className="mb-4 font-serif text-2xl font-semibold">Add a text</h2>

        <div className="mb-5 grid grid-cols-2 gap-1 rounded-lg bg-wash p-1 text-sm">
          {([['paste', 'Paste text', Type], ['url', 'Use a link', Link2]] as const).map(([m, text, Icon]) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 transition-colors ${
                mode === m ? 'bg-ink text-paper' : 'text-pencil hover:text-ink'
              }`}
            >
              <Icon size={14} /> {text}
            </button>
          ))}
        </div>

        <label className={label}>Title</label>
        <input className={`${input} mb-4`} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Taken from the page if left empty" />

        <label className={label}>Language</label>
        <select className={`${input} mb-4`} value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="auto">Auto-detect</option>
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>{l.name}</option>
          ))}
        </select>

        {mode === 'paste' ? (
          <>
            <label className={label}>Text</label>
            <textarea
              rows={8}
              className={`${input} mb-5 resize-none`}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Paste your text here…"
            />
          </>
        ) : (
          <>
            <label className={label}>Page URL</label>
            <input
              className={`${input} mb-2`}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && importUrl()}
              placeholder="https://elpais.com/…"
            />
            <p className="mb-5 text-xs text-pencil">Scrollingo keeps the article text and drops menus and ads. Pages behind a paywall may come through empty.</p>
          </>
        )}

        {error && <p className="mb-4 text-sm text-red">{error}</p>}

        <div className="flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 text-sm text-pencil hover:text-ink">
            Cancel
          </button>
          <button
            onClick={mode === 'paste' ? importPasted : importUrl}
            disabled={loading || (mode === 'paste' ? !content.trim() : !url.trim())}
            className="flex items-center gap-2 rounded-lg bg-ink px-5 py-2 text-sm font-semibold text-paper hover:bg-blue disabled:opacity-40"
          >
            {loading && <Loader2 size={14} className="animate-spin" />} Add text
          </button>
        </div>
      </div>
    </div>
  );
}
