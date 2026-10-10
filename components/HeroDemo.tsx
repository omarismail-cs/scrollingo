'use client';

import { useState } from 'react';
import { tokenize } from '@/lib/text';

// A live, offline version of the reader: click a word to see it annotated.
const SENTENCE = 'Cada mañana leo el periódico en un café pequeño junto al río.';
const GLOSSARY: Record<string, string> = {
  cada: 'every', mañana: 'morning', leo: 'I read', el: 'the', periódico: 'newspaper', en: 'in', un: 'a',
  café: 'café', pequeño: 'small', junto: 'next', al: 'to the', río: 'river',
};

export default function HeroDemo() {
  const [picked, setPicked] = useState('periódico');
  return (
    <p className="font-serif text-[clamp(2rem,5vw,3.6rem)] leading-[1.5] tracking-[-0.01em] text-ink">
      {tokenize(SENTENCE).map((tok, i) => {
        if (!tok.isWord) return tok.text;
        const key = tok.text.toLowerCase();
        const on = key === picked;
        return (
          <button
            key={i}
            onClick={() => setPicked(key)}
            className={`relative cursor-pointer rounded-[3px] ${on ? '' : 'hover:bg-wash'}`}
            style={on ? { background: 'linear-gradient(transparent 22%, var(--color-marker) 22%, var(--color-marker) 90%, transparent 90%)' } : undefined}
          >
            {on && (
              <span className="absolute bottom-[88%] left-1/2 -translate-x-1/2 whitespace-nowrap font-sans text-[0.32em] font-semibold tracking-normal text-blue">
                {GLOSSARY[key]}
              </span>
            )}
            {tok.text}
          </button>
        );
      })}
    </p>
  );
}
