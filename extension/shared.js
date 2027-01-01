// Shared between the content script, the extension's pages and the service worker.
// (Loaded as a classic script / importScripts, so it attaches to globalThis.)
globalThis.SCROLLINGO = {
  LANGUAGES: [
    ['en', 'English', 'en-US'], ['es', 'Spanish', 'es-ES'], ['fr', 'French', 'fr-FR'],
    ['de', 'German', 'de-DE'], ['it', 'Italian', 'it-IT'], ['pt', 'Portuguese', 'pt-PT'],
    ['ru', 'Russian', 'ru-RU'], ['zh', 'Chinese', 'zh-CN'], ['ja', 'Japanese', 'ja-JP'],
    ['ko', 'Korean', 'ko-KR'], ['ar', 'Arabic', 'ar-SA'], ['nl', 'Dutch', 'nl-NL'],
    ['pl', 'Polish', 'pl-PL'], ['sv', 'Swedish', 'sv-SE'], ['tr', 'Turkish', 'tr-TR'],
  ],

  ttsTag(code) {
    const base = String(code || '').toLowerCase().split(/[-_]/)[0];
    const hit = this.LANGUAGES.find(([c]) => c === base);
    return hit ? hit[2] : base || 'en-US';
  },

  /** Installed voices for a language, best first: natural-sounding ones, then the right accent. */
  voicesFor(voices, code) {
    const tag = this.ttsTag(code).toLowerCase();
    const norm = (v) => v.lang.toLowerCase().replace('_', '-');
    const score = (v) =>
      (/natural|neural|online|premium|enhanced/i.test(v.name) ? 4 : 0) + (norm(v) === tag ? 2 : 0) + (/google/i.test(v.name) ? 0 : 1);
    return voices.filter((v) => norm(v).split('-')[0] === tag.split('-')[0]).sort((a, b) => score(b) - score(a));
  },

  /** The voice picked in Settings for this language, or the best installed one. */
  pickVoice(voices, code, chosen) {
    const list = this.voicesFor(voices, code);
    return list.find((v) => v.name === chosen) || list[0] || null;
  },

  languageName(code) {
    const base = String(code || '').toLowerCase().split(/[-_]/)[0];
    const hit = this.LANGUAGES.find(([c]) => c === base);
    return hit ? hit[1] : base.toUpperCase();
  },

  /** Identifies a saved word: one entry per word and language. */
  wordKey(w) {
    return `${w.sourceLanguage}:${String(w.word).trim().toLowerCase()}`;
  },

  isDue(w, now = Date.now()) {
    return !w.nextReview || w.nextReview <= now;
  },

  /** SM-2 spaced repetition. */
  schedule(card, grade, now = Date.now()) {
    const DAY = 24 * 60 * 60 * 1000;
    const q = { again: 1, hard: 3, good: 4, easy: 5 }[grade];
    let easeFactor = card.easeFactor || 2.5;
    let interval = card.interval || 0;
    let reviewCount = card.reviewCount || 0;
    if (q < 3) return { easeFactor: Math.max(1.3, easeFactor - 0.2), interval: 0, reviewCount: 0, nextReview: now };
    reviewCount += 1;
    if (reviewCount === 1) interval = 1;
    else if (reviewCount === 2) interval = 6;
    else interval = Math.round(interval * easeFactor);
    if (grade === 'hard') interval = Math.max(1, Math.round(interval * 0.6));
    if (grade === 'easy') interval = reviewCount === 1 ? 4 : Math.round(interval * 1.3);
    easeFactor = Math.max(1.3, easeFactor + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
    return { easeFactor, interval, reviewCount, nextReview: now + interval * DAY };
  },

  /**
   * Change the saved words or the library. Every change is made by the service
   * worker, one at a time, so two pages can't overwrite each other's.
   */
  async change(op, data) {
    const res = await chrome.runtime.sendMessage({ action: 'change', op, ...data });
    if (!res?.ok) throw new Error(res?.error || 'No response from the extension');
  },

  /** The extension's own pages: library, review, words. */
  pageUrl(view) {
    return chrome.runtime.getURL(`app.html#${view || 'library'}`);
  },
};
