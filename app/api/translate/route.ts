import { NextRequest, NextResponse } from 'next/server';
import { baseCode } from '@/lib/languages';
import type { TranslationResult } from '@/lib/translate';

const MAX_LENGTH = 500;
const LANG_RE = /^(auto|[a-z]{2,3}(-[A-Za-z]{2,4})?)$/;

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q')?.trim();
  const target = req.nextUrl.searchParams.get('target') || 'en';
  const source = req.nextUrl.searchParams.get('source') || 'auto';

  if (!q) return NextResponse.json({ error: 'Missing text' }, { status: 400 });
  if (q.length > MAX_LENGTH) {
    return NextResponse.json({ error: `Text is longer than ${MAX_LENGTH} characters` }, { status: 400 });
  }
  if (!LANG_RE.test(target) || target === 'auto' || !LANG_RE.test(source)) {
    return NextResponse.json({ error: 'Invalid language' }, { status: 400 });
  }

  const errors: string[] = [];
  for (const provider of [google, myMemory]) {
    try {
      const result = await provider(q, source, target);
      return NextResponse.json(result, {
        headers: { 'Cache-Control': 'public, max-age=86400' },
      });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  console.error('[translate] all providers failed:', errors);
  return NextResponse.json({ error: 'Translation service unavailable, try again shortly' }, { status: 502 });
}

/** Google Translate's public endpoint: detects the language and returns dictionary entries. */
async function google(q: string, source: string, target: string): Promise<TranslationResult> {
  const params = new URLSearchParams({ client: 'gtx', sl: source, tl: target, q });
  const res = await fetch(
    `https://translate.googleapis.com/translate_a/single?${params}&dt=t&dt=bd`,
    { signal: AbortSignal.timeout(6000) }
  );
  if (!res.ok) throw new Error(`google: HTTP ${res.status}`);
  const data = await res.json();

  // data[0]: [[translatedSegment, sourceSegment, ...], ...]
  // data[1]: [[partOfSpeech, [term, ...], ...], ...] for single words
  // data[2]: detected source language
  const translation = (data?.[0] ?? [])
    .map((seg: unknown[]) => (typeof seg?.[0] === 'string' ? seg[0] : ''))
    .join('')
    .trim();
  if (!translation) throw new Error('google: empty response');

  const alternatives: string[] = [];
  for (const entry of Array.isArray(data?.[1]) ? data[1] : []) {
    for (const term of Array.isArray(entry?.[1]) ? entry[1] : []) {
      if (typeof term === 'string' && term !== translation && !alternatives.includes(term)) {
        alternatives.push(term);
      }
    }
  }

  return {
    text: q,
    translation,
    alternatives: alternatives.slice(0, 5),
    sourceLanguage: baseCode(typeof data?.[2] === 'string' ? data[2] : source),
    targetLanguage: target,
  };
}

/** MyMemory fallback. It can't auto-detect, so "Autodetect" is best-effort. */
async function myMemory(q: string, source: string, target: string): Promise<TranslationResult> {
  const pair = `${source === 'auto' ? 'Autodetect' : source}|${target}`;
  const params = new URLSearchParams({ q, langpair: pair });
  const res = await fetch(`https://api.mymemory.translated.net/get?${params}`, {
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`mymemory: HTTP ${res.status}`);
  const data = await res.json();
  if (data.responseStatus !== 200 && data.responseStatus !== '200') {
    throw new Error(`mymemory: ${data.responseDetails ?? 'failed'}`);
  }
  return {
    text: q,
    translation: data.responseData.translatedText,
    alternatives: [],
    sourceLanguage: baseCode(data.responseData.detectedLanguage ?? source),
    targetLanguage: target,
  };
}
