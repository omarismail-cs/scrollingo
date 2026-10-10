'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BookmarkPlus, Check, Trash2, Volume2 } from 'lucide-react';
import { speak, stopSpeaking } from '@/lib/tts';
import { getLanguageName } from '@/lib/languages';
import { useStore, vocabKey } from '@/lib/store';
import type { Lookup } from './TextReader';

interface Props {
  lookup: Lookup;
  sourceLanguage: string;
  targetLanguage: string;
}

export default function TranslationPopup({ lookup, sourceLanguage, targetLanguage }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [placeBelow, setPlaceBelow] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const autoSpeak = useStore((s) => s.autoSpeak);
  const vocab = useStore((s) => s.vocab);
  const addVocabEntry = useStore((s) => s.addVocabEntry);
  const removeVocabEntry = useStore((s) => s.removeVocabEntry);
  const updateVocabEntry = useStore((s) => s.updateVocabEntry);

  const { text, result, error, anchor, context } = lookup;
  const detected = result?.sourceLanguage ?? sourceLanguage;
  const key = vocabKey({ word: text, sourceLanguage: detected });
  const saved = vocab.find((v) => vocabKey(v) === key);
  const translation = chosen ?? saved?.translation ?? result?.translation ?? null;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - 8));
    const below = anchor.top < height + 16;
    el.style.left = `${left}px`;
    el.style.top = `${below ? anchor.bottom + 10 : anchor.top - height - 10}px`;
    setPlaceBelow(below);
  }, [anchor, result, error, translation]);

  useEffect(() => {
    if (autoSpeak && result) speak(text, result.sourceLanguage);
  }, [autoSpeak, result, text]);

  useEffect(() => stopSpeaking, []);

  const save = (t = translation) => {
    if (!t) return;
    addVocabEntry({ word: text, translation: t, sourceLanguage: detected, targetLanguage, context });
  };

  // Like Readlang, every lookup is saved automatically; "Remove" undoes it.
  const autoSaved = useRef(false);
  useEffect(() => {
    if (!result || autoSaved.current) return;
    autoSaved.current = true;
    if (!useStore.getState().vocab.some((v) => vocabKey(v) === vocabKey({ word: text, sourceLanguage: result.sourceLanguage }))) {
      useStore.getState().addVocabEntry({
        word: text,
        translation: result.translation,
        sourceLanguage: result.sourceLanguage,
        targetLanguage,
        context,
      });
    }
  }, [result, text, targetLanguage, context]);

  const choose = (alt: string) => {
    setChosen(alt);
    if (saved) updateVocabEntry(saved.id, { translation: alt });
  };

  return (
    <div ref={ref} data-popup className="fixed left-0 top-0 z-[200] font-sans">
      <div className="relative w-max min-w-[180px] max-w-[320px] rounded-xl border border-rule bg-sheet px-4 pb-3 pt-3 shadow-[0_10px_30px_-8px_rgba(25,28,46,0.28)]">
        <div
          className={`absolute left-1/2 -ml-[6px] h-3 w-3 rotate-45 bg-sheet ${
            placeBelow ? '-top-[7px] border-l border-t border-rule' : '-bottom-[7px] border-b border-r border-rule'
          }`}
        />

        {!result && !error && <p className="py-1 text-sm text-pencil">Translating…</p>}
        {error && <p className="py-1 text-sm text-red">{error}</p>}

        {result && translation && (
          <>
            <p className="break-words text-lg font-semibold leading-snug">{translation}</p>

            {result.alternatives.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                {[result.translation, ...result.alternatives].map((alt) => (
                  <button
                    key={alt}
                    onClick={() => choose(alt)}
                    aria-pressed={alt === translation}
                    className={alt === translation ? 'font-medium text-ink underline decoration-marker decoration-[3px] underline-offset-4' : 'text-pencil hover:text-ink'}
                  >
                    {alt}
                  </button>
                ))}
              </div>
            )}

            <div className="mt-3 flex items-center gap-1 border-t border-rule pt-2 text-xs text-pencil">
              <span className="mr-auto">
                {getLanguageName(detected)} to {getLanguageName(targetLanguage)}
              </span>
              <IconButton title="Listen" onClick={() => speak(text, detected)}>
                <Volume2 size={14} />
              </IconButton>
              {saved ? (
                <button
                  onClick={() => removeVocabEntry(saved.id)}
                  title="Remove from your words"
                  className="group flex items-center gap-1 rounded px-1.5 py-1 font-medium text-green hover:text-red"
                >
                  <Check size={13} className="group-hover:hidden" />
                  <Trash2 size={13} className="hidden group-hover:block" />
                  <span className="group-hover:hidden">Saved</span>
                  <span className="hidden group-hover:inline">Remove</span>
                </button>
              ) : (
                <button onClick={() => save()} className="flex items-center gap-1 rounded px-1.5 py-1 font-medium text-blue hover:bg-wash">
                  <BookmarkPlus size={13} /> Save
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function IconButton({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={onClick}
      className="flex-shrink-0 rounded p-1 text-pencil hover:bg-wash hover:text-ink"
    >
      {children}
    </button>
  );
}
