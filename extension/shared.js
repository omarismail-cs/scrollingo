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

  // Chinese, Japanese, Thai and a few others don't put spaces between words.
  UNSPACED: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u,
  segmenter: new Intl.Segmenter(undefined, { granularity: 'word' }),

  /** The words in a text, as [{ text, index }]. */
  words(text) {
    const found = [];
    for (const m of text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu)) {
      if (!this.UNSPACED.test(m[0])) {
        found.push({ text: m[0], index: m.index });
        continue;
      }
      for (const s of this.segmenter.segment(m[0])) {
        if (s.isWordLike) found.push({ text: s.segment, index: m.index + s.index });
      }
    }
    return found;
  },

  /**
   * Where a saved word or phrase is in its sentence, as { index, length }, or null.
   * Whole words first, so "el" isn't found inside "Ella".
   */
  locate(sentence, word) {
    if (!word) return null;
    if (this.UNSPACED.test(word)) {
      const hit = this.words(sentence).find((w) => w.text === word);
      if (hit) return { index: hit.index, length: word.length };
    }
    const literal = word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
    const m =
      new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${literal}(?![\\p{L}\\p{M}\\p{N}])`, 'iu').exec(sentence) ||
      new RegExp(literal, 'iu').exec(sentence);
    return m && { index: m.index, length: m[0].length };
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

  /** Draw the light/dark button: it shows what a click switches to. */
  showTheme(button, theme) {
    const dark = theme === 'dark';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) icon.setAttribute(k, v);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', dark
      ? 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'
      : 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z');
    icon.append(path);
    button.replaceChildren(icon);
    button.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
    button.setAttribute('aria-label', button.title);
  },

  /** Every open page listens for this and redraws itself. */
  toggleTheme(theme) {
    chrome.storage.local.set({ theme: theme === 'dark' ? 'light' : 'dark' });
  },

  /** The extension's own pages: library, review, words. */
  pageUrl(view) {
    return chrome.runtime.getURL(`app.html#${view || 'library'}`);
  },
};
