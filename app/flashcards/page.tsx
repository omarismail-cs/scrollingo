'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Volume2 } from 'lucide-react';
import { useHydrated, useStore, type VocabEntry } from '@/lib/store';
import { getLanguageName } from '@/lib/languages';
import { isDue, schedule, type Grade } from '@/lib/srs';
import { blankOut } from '@/lib/text';
import { speak } from '@/lib/tts';

type Mode = 'recognise' | 'recall';

const GRADES: { grade: Grade; label: string; key: string }[] = [
  { grade: 'again', label: 'Again', key: '1' },
  { grade: 'hard', label: 'Hard', key: '2' },
  { grade: 'good', label: 'Good', key: '3' },
  { grade: 'easy', label: 'Easy', key: '4' },
];

/** When a card would come back after this grade, Anki-style ("in 6 days"). */
function nextLabel(card: VocabEntry, grade: Grade): string {
  const { interval } = schedule(card, grade);
  if (interval === 0) return 'this session';
  return interval === 1 ? 'tomorrow' : interval < 30 ? `in ${interval} days` : `in ${Math.round(interval / 30)} mo`;
}

export default function FlashcardsPage() {
  const hydrated = useHydrated();
  const vocab = useStore((s) => s.vocab);
  const [session, setSession] = useState(0);
  const [mode, setMode] = useState<Mode>('recall');

  if (!hydrated) return null;

  if (vocab.length === 0) {
    return (
      <Empty
        title="No flashcards yet"
        desc="Every word you look up while reading becomes a flashcard. Read something, and come back here to review."
        cta={{ href: '/reader', label: 'Start reading' }}
      />
    );
  }

  return <Session key={session} mode={mode} setMode={setMode} onRestart={() => setSession((n) => n + 1)} />;
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function Session({ mode, setMode, onRestart }: { mode: Mode; setMode: (m: Mode) => void; onRestart: () => void }) {
  const vocab = useStore((s) => s.vocab);
  const recordReview = useStore((s) => s.recordReview);
  // The queue is fixed when the session starts; "Again" puts a card back at the end.
  const [queue, setQueue] = useState(() => shuffle(vocab.filter((v) => isDue(v)).map((v) => v.id)));
  const [total] = useState(queue.length);
  const [revealed, setRevealed] = useState(false);
  const [tally, setTally] = useState<Record<Grade, number>>({ again: 0, hard: 0, good: 0, easy: 0 });

  // Skip cards deleted from the vocabulary mid-session.
  const card = queue.map((id) => vocab.find((v) => v.id === id)).find(Boolean);

  const grade = useCallback(
    (g: Grade) => {
      if (!card) return;
      recordReview(card.id, g);
      setTally((t) => ({ ...t, [g]: t[g] + 1 }));
      setQueue((q) => {
        const rest = q.filter((id) => id !== card.id);
        return g === 'again' ? [...rest, card.id] : rest;
      });
      setRevealed(false);
    },
    [card, recordReview]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (!revealed && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed) {
        const g = GRADES.find((x) => x.key === e.key);
        if (g) grade(g.grade);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [revealed, grade]);

  if (total === 0) {
    const next = Math.min(...vocab.map((v) => v.nextReview));
    return (
      <Empty
        title="Nothing to review right now"
        desc={`Your next card is due ${formatWhen(next)}. Meanwhile, reading more is the best practice.`}
        cta={{ href: '/reader', label: 'Read something new' }}
      />
    );
  }

  if (!card) {
    const reviewed = tally.hard + tally.good + tally.easy;
    return (
      <div className="mx-auto flex min-h-[calc(100vh-57px)] max-w-md flex-col justify-center px-6">
        <h2 className="mb-2 font-serif text-3xl font-semibold">Done for now</h2>
        <p className="mb-8 leading-relaxed text-pencil">
          You reviewed {reviewed} word{reviewed === 1 ? '' : 's'}
          {tally.again > 0 && ` and went back over ${tally.again} you missed`}.
        </p>
        <dl className="mb-10 grid grid-cols-4 border-y border-rule py-4">
          {GRADES.map((g) => (
            <div key={g.grade}>
              <dd className="font-serif text-3xl">{tally[g.grade]}</dd>
              <dt className="text-sm text-pencil">{g.label}</dt>
            </div>
          ))}
        </dl>
        <div className="flex gap-3">
          <Link href="/reader" className="rounded-lg bg-ink px-5 py-2.5 text-sm font-semibold text-paper hover:bg-blue">
            Keep reading
          </Link>
          <button onClick={onRestart} className="rounded-lg border border-rule bg-sheet px-5 py-2.5 text-sm font-semibold hover:bg-wash">
            Check for more cards
          </button>
        </div>
      </div>
    );
  }

  const done = total - queue.length;
  const blank = mode === 'recall' && card.context ? blankOut(card.context, card.word) : null;

  return (
    <div className="mx-auto flex min-h-[calc(100vh-57px)] max-w-xl flex-col justify-center px-6 py-10">
      <div className="mb-6 flex items-center justify-between gap-4 text-sm">
        <div className="flex rounded-lg border border-rule bg-sheet p-0.5">
          {(['recall', 'recognise'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              aria-pressed={mode === m}
              className={`rounded-md px-3 py-1 ${mode === m ? 'bg-ink text-paper' : 'text-pencil hover:text-ink'}`}
            >
              {m === 'recall' ? 'Fill the gap' : 'Show the word'}
            </button>
          ))}
        </div>
        <span className="text-pencil">
          {queue.length} left of {total}
        </span>
      </div>
      <div className="mb-6 h-1 rounded-full bg-wash" role="progressbar" aria-valuenow={done} aria-valuemax={total}>
        <div className="h-1 rounded-full bg-ink transition-[width] duration-300" style={{ width: `${(done / total) * 100}%` }} />
      </div>

      <div
        className="flex min-h-[280px] flex-col justify-center rounded-xl border border-rule bg-sheet px-8 py-10 shadow-[0_1px_0_var(--color-rule),0_12px_24px_-16px_rgba(25,28,46,0.25)]"
        onClick={() => !blank && setRevealed(true)}
      >
        {blank ? (
          <ClozeCard
            key={`${card.id}-${Object.values(tally).reduce((a, b) => a + b, 0)}`}
            card={card}
            blank={blank}
            revealed={revealed}
            onReveal={() => setRevealed(true)}
          />
        ) : (
          <RecogniseCard card={card} revealed={revealed} />
        )}
      </div>

      <div className="mt-4 min-h-[68px]">
        {revealed ? (
          <div className="grid grid-cols-4 gap-2">
            {GRADES.map((g) => (
              <button
                key={g.grade}
                onClick={() => grade(g.grade)}
                className={`rounded-lg border px-2 py-2 text-left hover:bg-wash ${
                  g.grade === 'again' ? 'border-red/30' : 'border-rule'
                } bg-sheet`}
              >
                <span className={`block text-sm font-semibold ${g.grade === 'again' ? 'text-red' : ''}`}>
                  {g.label} <kbd className="ml-1 font-sans text-[11px] font-normal text-pencil">{g.key}</kbd>
                </span>
                <span className="block text-xs text-pencil">{nextLabel(card, g.grade)}</span>
              </button>
            ))}
          </div>
        ) : (
          !blank && (
            <button onClick={() => setRevealed(true)} className="w-full rounded-lg bg-ink py-3 text-sm font-semibold text-paper hover:bg-blue">
              Show answer <kbd className="ml-1 font-sans text-xs font-normal opacity-60">space</kbd>
            </button>
          )
        )}
      </div>
    </div>
  );
}

function SpeakButton({ text, lang }: { text: string; lang: string }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        speak(text, lang);
      }}
      aria-label="Listen"
      title="Listen"
      className="rounded p-1 text-pencil hover:bg-wash hover:text-ink"
    >
      <Volume2 size={16} />
    </button>
  );
}

function RecogniseCard({ card, revealed }: { card: VocabEntry; revealed: boolean }) {
  return (
    <div className="cursor-pointer">
      <div className="flex items-center gap-2">
        <span className="font-serif text-4xl font-semibold">{card.word}</span>
        <SpeakButton text={card.word} lang={card.sourceLanguage} />
      </div>
      <p className={`mt-2 text-2xl font-semibold text-blue ${revealed ? '' : 'invisible'}`}>{card.translation}</p>
      {card.context && <p className="mt-6 font-serif text-lg italic leading-relaxed text-pencil">{card.context.trim()}</p>}
    </div>
  );
}

const normalise = (s: string) =>
  s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

function ClozeCard({
  card,
  blank,
  revealed,
  onReveal,
}: {
  card: VocabEntry;
  blank: { before: string; after: string };
  revealed: boolean;
  onReveal: () => void;
}) {
  const [answer, setAnswer] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);

  const typed = answer.trim();
  const exact = typed.toLowerCase() === card.word.toLowerCase();
  const close = !exact && normalise(answer) === normalise(card.word);
  const verdict = !typed ? null : exact ? 'Correct.' : close ? 'Nearly: check the accents.' : `You wrote “${typed}”.`;

  return (
    <>
      <p className="mb-5 text-sm text-pencil">
        Which {getLanguageName(card.sourceLanguage)} word means <span className="font-semibold text-ink">{card.translation}</span>?
      </p>
      <p className="font-serif text-2xl leading-relaxed">
        {blank.before}
        {revealed ? (
          <span
            className="font-semibold"
            style={{ background: 'linear-gradient(transparent 20%, var(--color-marker) 20%, var(--color-marker) 90%, transparent 90%)' }}
          >
            {card.word}
          </span>
        ) : (
          <span className="mx-1 inline-block w-24 border-b-2 border-ink align-baseline">&nbsp;</span>
        )}
        {blank.after}
      </p>
      {revealed ? (
        <div className="mt-6 flex items-center gap-2 text-sm">
          {verdict && <span className={exact ? 'font-medium text-green' : 'text-pencil'}>{verdict}</span>}
          <SpeakButton text={card.word} lang={card.sourceLanguage} />
        </div>
      ) : (
        <form
          className="mt-6 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onReveal();
          }}
        >
          <input
            ref={inputRef}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="Type the missing word"
            aria-label="Missing word"
            className="min-w-0 flex-1 rounded-lg border border-rule bg-paper px-3 py-2 outline-none focus:border-blue"
          />
          <button className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-blue">
            {typed ? 'Check' : 'Show answer'}
          </button>
        </form>
      )}
    </>
  );
}

function formatWhen(ts: number) {
  const hours = Math.round((ts - Date.now()) / 3_600_000);
  if (hours < 1) return 'in less than an hour';
  if (hours < 24) return `in ${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.round(hours / 24);
  return `in ${days} day${days === 1 ? '' : 's'}`;
}

function Empty({ title, desc, cta }: { title: string; desc: string; cta: { href: string; label: string } }) {
  return (
    <div className="mx-auto flex min-h-[calc(100vh-57px)] max-w-md flex-col justify-center px-6">
      <h2 className="mb-3 font-serif text-3xl font-semibold">{title}</h2>
      <p className="mb-7 leading-relaxed text-pencil">{desc}</p>
      <Link href={cta.href} className="self-start rounded-lg bg-ink px-5 py-2.5 text-sm font-semibold text-paper hover:bg-blue">
        {cta.label}
      </Link>
    </div>
  );
}
