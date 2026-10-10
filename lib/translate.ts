export interface TranslationResult {
  text: string;
  translation: string;
  /** Dictionary alternatives for single words, when the provider has them */
  alternatives: string[];
  sourceLanguage: string;
  targetLanguage: string;
}

const cache = new Map<string, Promise<TranslationResult>>();

export function translateText(
  text: string,
  targetLang: string,
  sourceLang = 'auto'
): Promise<TranslationResult> {
  const key = `${sourceLang}|${targetLang}|${text.toLowerCase()}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const params = new URLSearchParams({ q: text, target: targetLang, source: sourceLang });
  const request = fetch(`/api/translate?${params}`).then(async (res) => {
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Translation failed');
    return data as TranslationResult;
  });

  cache.set(key, request);
  // Don't cache failures, so the user can retry.
  request.catch(() => cache.delete(key));
  return request;
}
