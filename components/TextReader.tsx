'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { translateText, type TranslationResult } from '@/lib/translate';
import { useStore } from '@/lib/store';
import { sentenceAround, tokenize, type Token } from '@/lib/text';
import TranslationPopup from './TranslationPopup';

interface Props {
  text: string;
  sourceLanguage?: string;
}

export interface Lookup {
  text: string;
  context: string;
  anchor: DOMRect;
  /** token key of the clicked word, for highlighting; null for phrases */
  tokenKey: string | null;
  result: TranslationResult | null;
  error: string | null;
}

const MAX_PHRASE = 300;

export default function TextReader({ text, sourceLanguage = 'auto' }: Props) {
  const targetLanguage = useStore((s) => s.targetLanguage);
  const vocab = useStore((s) => s.vocab);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const paragraphs = useMemo(
    () => text.split(/\n+/).map((p) => p.trim()).filter(Boolean).map((p) => ({ text: p, tokens: tokenize(p) })),
    [text]
  );

  // Only the spot a word was saved from is highlighted, not every copy of it:
  // the same word can mean something else in another sentence.
  const savedSpots = useMemo(() => {
    const spots = new Map<string, Set<string>>();
    for (const v of vocab) {
      const word = v.word.toLowerCase();
      if (!v.context) continue;
      if (!spots.has(word)) spots.set(word, new Set());
      spots.get(word)!.add(v.context);
    }
    return spots;
  }, [vocab]);

  const translate = useCallback(
    (phrase: string, context: string, anchor: DOMRect, tokenKey: string | null) => {
      setLookup({ text: phrase, context, anchor, tokenKey, result: null, error: null });
      translateText(phrase, targetLanguage, sourceLanguage).then(
        (result) => setLookup((cur) => (cur?.text === phrase ? { ...cur, result } : cur)),
        (err: Error) => setLookup((cur) => (cur?.text === phrase ? { ...cur, error: err.message } : cur))
      );
    },
    [targetLanguage, sourceLanguage]
  );

  const close = useCallback(() => setLookup(null), []);

  // One delegated click handler instead of one per word.
  const handleMouseUp = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      const sel = window.getSelection();
      const selected = sel && !sel.isCollapsed ? sel.toString().replace(/\s+/g, ' ').trim() : '';

      if (selected && sel) {
        if (selected.length > MAX_PHRASE) return;
        const range = sel.getRangeAt(0);
        const para = (range.startContainer.parentElement?.closest('p')?.textContent ?? '');
        const at = para.indexOf(selected);
        const context = at >= 0 ? sentenceAround(para, at, at + selected.length) : para;
        translate(selected, context, range.getBoundingClientRect(), null);
        return;
      }

      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-token]');
      if (!el) return close();
      const [pi, ti] = el.dataset.token!.split('-').map(Number);
      const para = paragraphs[pi];
      const token = para.tokens[ti];
      translate(
        token.text,
        sentenceAround(para.text, token.start, token.start + token.text.length),
        el.getBoundingClientRect(),
        el.dataset.token!
      );
    },
    [paragraphs, translate, close]
  );

  // Close on outside click, Escape, or when the reading pane scrolls.
  useEffect(() => {
    if (!lookup) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('[data-popup]') && !containerRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onScroll = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.('[data-popup]')) close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [lookup, close]);

  return (
    <div className="relative">
      <div
        ref={containerRef}
        className="select-text space-y-6 font-serif text-[1.25rem] leading-[1.8] text-ink"
        onMouseUp={handleMouseUp}
      >
        {paragraphs.map((p, pi) => (
          <Paragraph
            key={pi}
            index={pi}
            text={p.text}
            tokens={p.tokens}
            savedSpots={savedSpots}
            activeKey={lookup?.tokenKey ?? null}
          />
        ))}
      </div>

      {lookup && (
        <TranslationPopup
          key={`${lookup.tokenKey}:${lookup.text}`}
          lookup={lookup}
          sourceLanguage={sourceLanguage}
          targetLanguage={targetLanguage}
        />
      )}
    </div>
  );
}

const Paragraph = memo(function Paragraph({
  index,
  text,
  tokens,
  savedSpots,
  activeKey,
}: {
  index: number;
  text: string;
  tokens: Token[];
  savedSpots: Map<string, Set<string>>;
  activeKey: string | null;
}) {
  return (
    <p>
      {tokens.map((tok, ti) => {
        if (!tok.isWord) return tok.text;
        const key = `${index}-${ti}`;
        const cls = ['word-token'];
        const sentences = savedSpots.get(tok.text.toLowerCase());
        if (sentences?.has(sentenceAround(text, tok.start, tok.start + tok.text.length))) cls.push('saved');
        if (activeKey === key) cls.push('active');
        return (
          <span key={key} data-token={key} className={cls.join(' ')}>
            {tok.text}
          </span>
        );
      })}
    </p>
  );
});
