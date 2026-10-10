'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { useHydrated, useStore } from '@/lib/store';
import { LANGUAGES, getLanguageName, isSupportedLanguage } from '@/lib/languages';
import { translateText } from '@/lib/translate';
import { SAMPLE_TEXTS, type Sample } from '@/lib/samples';
import TextReader from '@/components/TextReader';
import ImportDialog from '@/components/ImportDialog';
import Switch from '@/components/Switch';

export default function ReaderPage() {
  const hydrated = useHydrated();
  const documents = useStore((s) => s.documents);
  const currentDocId = useStore((s) => s.currentDocId);
  const setCurrentDoc = useStore((s) => s.setCurrentDoc);
  const addDocument = useStore((s) => s.addDocument);
  const updateDocument = useStore((s) => s.updateDocument);
  const removeDocument = useStore((s) => s.removeDocument);
  const targetLanguage = useStore((s) => s.targetLanguage);
  const setTargetLanguage = useStore((s) => s.setTargetLanguage);
  const autoSpeak = useStore((s) => s.autoSpeak);
  const setAutoSpeak = useStore((s) => s.setAutoSpeak);
  const [showImport, setShowImport] = useState(false);

  const currentDoc = documents.find((d) => d.id === currentDocId) ?? null;
  const addSample = (s: Sample) => addDocument({ title: s.title, content: s.content, sourceLanguage: s.language });

  // Single words are often mis-detected (Spanish "libro" comes back as Italian), so
  // detect an "Auto-detect" document's language once from its opening text.
  const needsDetection = currentDoc?.sourceLanguage === 'auto' ? currentDoc : null;
  useEffect(() => {
    if (!needsDetection) return;
    translateText(needsDetection.content.slice(0, 400), targetLanguage)
      .then(({ sourceLanguage }) => {
        if (isSupportedLanguage(sourceLanguage)) updateDocument(needsDetection.id, { sourceLanguage });
      })
      .catch(() => {});
  }, [needsDetection, targetLanguage, updateDocument]);

  const deleteDoc = (id: string, title: string) => {
    if (window.confirm(`Delete “${title}”? The words you saved from it stay in your list.`)) removeDocument(id);
  };

  return (
    <div className="flex h-[calc(100vh-57px)]">
      <aside
        className={`flex w-72 flex-shrink-0 flex-col border-r border-rule bg-sheet ${
          currentDoc ? 'max-md:hidden' : 'max-md:w-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 pb-2 pt-5">
          <h2 className="font-semibold">Your library</h2>
          <button
            onClick={() => setShowImport(true)}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-blue hover:bg-wash"
          >
            <Plus size={15} /> Add text
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2">
          {hydrated && documents.length === 0 && (
            <p className="px-2 py-3 text-sm leading-relaxed text-pencil">
              Nothing here yet. Add an article you want to read, or start with one of the short samples below.
            </p>
          )}
          <ul>
            {documents.map((doc) => {
              const active = currentDocId === doc.id;
              return (
                <li key={doc.id} className="group relative">
                  <button
                    onClick={() => setCurrentDoc(doc.id)}
                    className={`w-full rounded-md px-2 py-2 pr-8 text-left ${active ? 'bg-wash' : 'hover:bg-wash/60'}`}
                  >
                    <span className={`block truncate text-[15px] ${active ? 'font-semibold' : ''}`}>{doc.title}</span>
                    <span className="block text-xs text-pencil">{getLanguageName(doc.sourceLanguage)}</span>
                  </button>
                  <button
                    onClick={() => deleteDoc(doc.id, doc.title)}
                    aria-label={`Delete ${doc.title}`}
                    className="absolute right-2 top-3 rounded p-0.5 text-pencil opacity-0 hover:text-red focus:opacity-100 group-hover:opacity-100"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 border-t border-rule px-2 py-3">
            <p className="mb-1 text-sm text-pencil">Samples</p>
            {SAMPLE_TEXTS.map((s) => (
              <button key={s.title} onClick={() => addSample(s)} className="block py-1 text-left text-sm text-blue hover:underline">
                {s.title}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3 border-t border-rule px-4 py-4 text-sm">
          <label className="flex items-center justify-between gap-3">
            <span>Translate into</span>
            <select
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value)}
              className="rounded-md border border-rule bg-sheet px-2 py-1 outline-none focus:border-blue"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>{l.name}</option>
              ))}
            </select>
          </label>
          <div className="flex items-center justify-between gap-3">
            <span>Read words aloud</span>
            <Switch checked={autoSpeak} onChange={setAutoSpeak} label="Read words aloud" />
          </div>
        </div>
      </aside>

      <div className={`flex-1 overflow-y-auto ${currentDoc ? '' : 'max-md:hidden'}`}>
        {currentDoc ? (
          <article className="mx-auto max-w-[42rem] px-6 pb-24 pt-10">
            <button
              onClick={() => setCurrentDoc(null)}
              className="mb-6 flex items-center gap-1 text-sm text-pencil hover:text-ink md:hidden"
            >
              <ArrowLeft size={15} /> Library
            </button>
            <header className="mb-10 border-b border-rule pb-6">
              <h1 className="font-serif text-[2rem] font-semibold leading-tight">{currentDoc.title}</h1>
              <p className="mt-3 text-sm text-pencil">
                {getLanguageName(currentDoc.sourceLanguage)} to {getLanguageName(targetLanguage)}. Click a word to
                translate it, or drag across a phrase.
                {currentDoc.sourceUrl && (
                  <>
                    {' '}
                    <a
                      href={currentDoc.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-blue hover:underline"
                    >
                      Original page <ExternalLink size={12} />
                    </a>
                  </>
                )}
              </p>
            </header>
            <TextReader text={currentDoc.content} sourceLanguage={currentDoc.sourceLanguage} />
          </article>
        ) : (
          <div className="flex h-full items-center justify-center px-6">
            <div className="max-w-sm">
              <h2 className="mb-2 font-serif text-2xl font-semibold">Pick something to read</h2>
              <p className="mb-6 leading-relaxed text-pencil">
                Choose a text from your library, or add a new one by pasting it or giving its link.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => setShowImport(true)}
                  className="rounded-lg bg-ink px-4 py-2.5 text-sm font-semibold text-paper hover:bg-blue"
                >
                  Add text
                </button>
                {hydrated && documents.length === 0 && (
                  <button
                    onClick={() => addSample(SAMPLE_TEXTS[0])}
                    className="rounded-lg border border-rule bg-sheet px-4 py-2.5 text-sm font-semibold hover:bg-wash"
                  >
                    Try a Spanish sample
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {showImport && <ImportDialog onClose={() => setShowImport(false)} />}
    </div>
  );
}
