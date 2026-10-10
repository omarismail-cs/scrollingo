export interface Language {
  code: string;
  name: string;
  /** BCP-47 tag used for speech synthesis */
  ttsTag: string;
}

export const LANGUAGES: Language[] = [
  { code: 'en', name: 'English', ttsTag: 'en-US' },
  { code: 'es', name: 'Spanish', ttsTag: 'es-ES' },
  { code: 'fr', name: 'French', ttsTag: 'fr-FR' },
  { code: 'de', name: 'German', ttsTag: 'de-DE' },
  { code: 'it', name: 'Italian', ttsTag: 'it-IT' },
  { code: 'pt', name: 'Portuguese', ttsTag: 'pt-PT' },
  { code: 'ru', name: 'Russian', ttsTag: 'ru-RU' },
  { code: 'zh', name: 'Chinese', ttsTag: 'zh-CN' },
  { code: 'ja', name: 'Japanese', ttsTag: 'ja-JP' },
  { code: 'ko', name: 'Korean', ttsTag: 'ko-KR' },
  { code: 'ar', name: 'Arabic', ttsTag: 'ar-SA' },
  { code: 'nl', name: 'Dutch', ttsTag: 'nl-NL' },
  { code: 'pl', name: 'Polish', ttsTag: 'pl-PL' },
  { code: 'sv', name: 'Swedish', ttsTag: 'sv-SE' },
  { code: 'tr', name: 'Turkish', ttsTag: 'tr-TR' },
];

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));

/** Normalise codes like "es-419" or "zh-CN" to our two-letter codes. */
export function baseCode(code: string): string {
  return code.toLowerCase().split(/[-_]/)[0];
}

export function getLanguageName(code: string): string {
  if (!code || code === 'auto') return 'Auto-detect';
  return BY_CODE.get(baseCode(code))?.name ?? code.toUpperCase();
}

export function getTtsTag(code: string): string {
  return BY_CODE.get(baseCode(code))?.ttsTag ?? code;
}

export function isSupportedLanguage(code: string): boolean {
  return BY_CODE.has(code);
}
