// Letters, combining marks and digits in any script. Apostrophes inside a
// word (don't, aujourd'hui) are kept so they translate as one unit.
const WORD_PATTERN = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu;

export interface Token {
  text: string;
  isWord: boolean;
  /** Offset of the token in the source paragraph */
  start: number;
}

export function tokenize(paragraph: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const match of paragraph.matchAll(WORD_PATTERN)) {
    const start = match.index;
    if (start > last) tokens.push({ text: paragraph.slice(last, start), isWord: false, start: last });
    tokens.push({ text: match[0], isWord: true, start });
    last = start + match[0].length;
  }
  if (last < paragraph.length) {
    tokens.push({ text: paragraph.slice(last), isWord: false, start: last });
  }
  return tokens;
}

const SENTENCE_END = /[.!?。！？…]/;

/** The sentence of `text` that contains the character range [start, end). */
export function sentenceAround(text: string, start: number, end = start): string {
  let s = start;
  while (s > 0 && !(SENTENCE_END.test(text[s - 1]) && /\s/.test(text[s] ?? ' '))) s--;
  let e = end;
  while (e < text.length && !SENTENCE_END.test(text[e])) e++;
  // Include the terminating punctuation and any closing quote.
  while (e < text.length && /[.!?。！？…"'»”)]/.test(text[e])) e++;
  const sentence = text.slice(s, e).trim();
  return sentence.length > 300 ? text.slice(Math.max(0, start - 120), end + 120).trim() : sentence;
}

/** Replace the first case-insensitive occurrence of `word` in `sentence`. */
export function blankOut(sentence: string, word: string): { before: string; after: string } | null {
  const i = sentence.toLowerCase().indexOf(word.toLowerCase());
  if (i === -1) return null;
  return { before: sentence.slice(0, i), after: sentence.slice(i + word.length) };
}
