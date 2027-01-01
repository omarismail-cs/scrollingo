(() => {
  'use strict';
  if (window.__scrollingoLoaded) return;
  window.__scrollingoLoaded = true;

  const S = globalThis.SCROLLINGO;
  const WORD_CHAR = /[\p{L}\p{M}\p{N}'’]/u;
  // Form controls, media and editable areas are left alone so the page keeps working.
  // Links are translatable with Alt+click; a plain click still follows the link.
  const NO_TRANSLATE =
    'input, textarea, select, button, [contenteditable=""], [contenteditable="true"], iframe, canvas, svg, video, audio, script, style, noscript';
  const BLOCK = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, dd, dt, figcaption, article, section, div';
  const SENTENCE_END = /[.!?。！？…]/;
  const SENTENCE_END_UNSPACED = /[。！？]/; // no space follows these
  const HAS_HIGHLIGHTS = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function';

  // Set by reader.html: the extension's own reading page is always clickable.
  const READER = !!window.SCROLLINGO_READER;
  const cache = new Map();
  // Single words are often mis-detected (Spanish "libro" comes back as Italian),
  // so we translate in the page's language: <html lang>, or detected from a sentence.
  let detectedLang = null;
  const pageLang = () => (document.documentElement.lang || '').toLowerCase().split(/[-_]/)[0] || detectedLang;
  let active = false;
  let bubble = null; // { text, range, wrap, caret }
  let mouseDown = null;
  let host = null;
  let shadow = null;
  // Only the exact spots you looked up are highlighted, never every copy of a
  // word: the same word can mean something else in another sentence.
  // savedRanges: occurrences saved since this page opened.
  // savedHere: word -> sentences it was saved from on this page, so those
  // spots are highlighted again after a reload.
  const savedRanges = [];
  let savedHere = new Map();

  // ── Helpers ────────────────────────────────────────────────────────────────

  const alive = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false; // extension was reloaded; this content script is orphaned
    }
  };

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  const insideUI = (target) => !!host && (target === host || host.contains(target));

  function elementOf(node) {
    return node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
  }

  function blocked(node) {
    const elem = elementOf(node);
    if (!elem) return true;
    if (elem.id === 'scrollingo-host') return true;
    return !!elem.closest(NO_TRANSLATE);
  }

  /** In the reader only the title and text are for translating, not its buttons and hints. */
  const readingPart = (node) => (READER ? elementOf(node)?.closest('article:not(.empty) > h1, .text') : document);

  // ── Highlights (CSS Custom Highlight API: no page DOM is modified) ─────────

  function setHighlight(name, ranges) {
    if (!HAS_HIGHLIGHTS) return;
    const list = (Array.isArray(ranges) ? ranges : [ranges]).filter(Boolean);
    if (list.length) CSS.highlights.set(name, new Highlight(...list));
    else CSS.highlights.delete(name);
  }

  let savedTimer = 0;
  function scheduleSavedHighlights() {
    clearTimeout(savedTimer);
    savedTimer = setTimeout(paintSavedWords, 250);
  }

  function paintSavedWords() {
    if (!active || !document.body) return setHighlight('scrollingo-saved', []);
    const ranges = savedRanges.filter((r) => !r.collapsed);
    if (savedHere.size) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) =>
          n.textContent.trim() && !blocked(n) && readingPart(n) && n.parentElement.offsetParent !== null
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT,
      });
      for (let node = walker.nextNode(); node && ranges.length < 2000; node = walker.nextNode()) {
        for (const w of S.words(node.textContent)) {
          const sentences = savedHere.get(w.text.toLowerCase());
          if (!sentences) continue;
          const r = new Range();
          r.setStart(node, w.index);
          r.setEnd(node, w.index + w.text.length);
          if (sentences.has(sentenceFor(r))) ranges.push(r);
        }
      }
    }
    setHighlight('scrollingo-saved', ranges);
  }

  async function loadSavedWords() {
    if (!alive()) return;
    const { savedWords: list = [] } = await chrome.storage.local.get('savedWords');
    const here = pageUrl();
    savedHere = new Map();
    for (const w of list) {
      const word = w.word.trim().toLowerCase();
      if (/\s/.test(word) || !w.context || (w.sourceUrl || '').split('#')[0] !== here) continue;
      if (!savedHere.has(word)) savedHere.set(word, new Set());
      savedHere.get(word).add(w.context);
    }
    scheduleSavedHighlights();
  }

  function markSaved(range, on) {
    const i = savedRanges.findIndex((r) => r.compareBoundaryPoints(Range.START_TO_START, range) === 0 &&
      r.compareBoundaryPoints(Range.END_TO_END, range) === 0);
    if (on && i < 0) savedRanges.push(range.cloneRange());
    if (!on && i >= 0) savedRanges.splice(i, 1);
    paintSavedWords();
  }

  const pageObserver = new MutationObserver((records) => {
    if (records.some((r) => !insideUI(r.target))) scheduleSavedHighlights();
  });

  // ── Finding words ──────────────────────────────────────────────────────────

  function caretRange(x, y) {
    if (document.caretRangeFromPoint) {
      try {
        return document.caretRangeFromPoint(x, y);
      } catch {
        return null;
      }
    }
    const pos = document.caretPositionFromPoint?.(x, y);
    if (!pos?.offsetNode) return null;
    const r = document.createRange();
    r.setStart(pos.offsetNode, pos.offset);
    return r;
  }

  function wordAtPoint(x, y) {
    if (blocked(document.elementFromPoint(x, y))) return null;
    const caret = caretRange(x, y);
    const node = caret?.startContainer;
    if (!node || node.nodeType !== Node.TEXT_NODE || blocked(node) || !readingPart(node)) return null;

    const text = node.textContent || '';
    let s = caret.startOffset;
    let e = caret.startOffset;
    while (s > 0 && WORD_CHAR.test(text[s - 1])) s--;
    while (e < text.length && WORD_CHAR.test(text[e])) e++;
    while (s < e && /['’]/.test(text[s])) s++;
    while (e > s && /['’]/.test(text[e - 1])) e--;

    // Usually one word; several when the language doesn't put spaces between them.
    for (const w of S.words(text.slice(s, e))) {
      const start = s + w.index;
      const end = start + w.text.length;
      if (caret.startOffset < start || caret.startOffset > end || w.text.length > 60) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      // caretRangeFromPoint snaps to the nearest text even in empty space; make sure we're on it.
      const onWord = [...range.getClientRects()].some(
        (r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1
      );
      if (onWord) return { text: w.text, range };
    }
    return null;
  }

  /** The sentence around a range, saved with the word as flashcard context. */
  function sentenceFor(range) {
    const block = elementOf(range.startContainer)?.closest(BLOCK);
    if (!block) return '';
    const text = block.textContent || '';
    const before = document.createRange();
    before.setStart(block, 0);
    before.setEnd(range.startContainer, range.startOffset);
    const at = before.toString().length;
    const len = range.toString().length;

    let s = at;
    while (s > 0 && !SENTENCE_END_UNSPACED.test(text[s - 1]) && !(SENTENCE_END.test(text[s - 1]) && /\s/.test(text[s] || ' '))) s--;
    while (s > 0 && s < at && /[”」』）]/.test(text[s])) s++; // closes the sentence before
    let e = at + len;
    while (e < text.length && !SENTENCE_END.test(text[e])) e++;
    while (e < text.length && /[.!?。！？…"'»”)」』）]/.test(text[e])) e++;
    const clean = (str) => str.replace(/\s+/g, ' ').trim();
    const sentence = clean(text.slice(s, e));
    return sentence.length > 300 ? clean(text.slice(Math.max(0, at - 120), at + len + 120)) : sentence;
  }

  // ── Inline translation bubble ──────────────────────────────────────────────

  // Colours come from palette.css: custom properties on the host reach into its shadow.
  const UI_CSS = `
    /* all: initial skips direction, so RTL pages would mirror the UI without the second rule. */
    :host { all: initial !important; direction: ltr !important; unicode-bidi: isolate !important; }
    .ui { direction: ltr; text-align: left; writing-mode: horizontal-tb; letter-spacing: normal; word-spacing: normal;
      text-transform: none; font-style: normal; font-weight: 400; line-height: 1.4; white-space: normal; }
    * { box-sizing: border-box; }
    .ui { font: 14px/1.4 ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: var(--ink);
      -webkit-font-smoothing: antialiased; }
    :host([data-theme="dark"]) .ui { color-scheme: dark; }
    button, select { font: inherit; color: inherit; }
    button { cursor: pointer; border: 0; background: none; padding: 0; }
    :focus-visible { outline: 2px solid var(--blue); outline-offset: 2px; border-radius: 4px; }

    /* Translation bubble */
    .wrap { position: fixed; z-index: 2147483647; animation: rise .12s ease-out; }
    @keyframes rise { from { opacity: 0; transform: translateY(4px); } }
    .bubble { position: relative; width: max-content; min-width: 150px; max-width: 320px; background: var(--sheet);
      border: 1px solid var(--rule); border-radius: 12px; padding: 12px 16px 8px;
      box-shadow: 0 10px 30px -8px var(--shadow); }
    .caret { position: absolute; left: var(--caret-x, 50%); bottom: -7px; width: 12px; height: 12px; margin-left: -6px;
      background: var(--sheet); border-right: 1px solid var(--rule); border-bottom: 1px solid var(--rule); transform: rotate(45deg); }
    .caret.below { bottom: auto; top: -7px; border: 0; border-left: 1px solid var(--rule); border-top: 1px solid var(--rule); }
    /* Translations into Arabic or Hebrew still read right to left inside the LTR bubble. */
    .trans, .alt { unicode-bidi: plaintext; }
    .trans { font-size: 17px; font-weight: 650; line-height: 1.3; word-break: break-word; }
    .status { color: var(--pencil); font-size: 13px; }
    .status.err { color: var(--red); }
    .alts { display: flex; flex-wrap: wrap; column-gap: 12px; row-gap: 4px; margin-top: 4px; font-size: 13px; }
    .alt { color: var(--pencil); }
    .alt:hover { color: var(--ink); }
    .alt.on { color: var(--ink); font-weight: 550; text-decoration: underline 3px var(--marker); text-underline-offset: 4px; }
    .foot { display: flex; align-items: center; gap: 4px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--rule);
      color: var(--pencil); font-size: 12px; }
    .foot .lang { margin-right: auto; padding-right: 8px; white-space: nowrap; }
    .act { border-radius: 4px; padding: 4px 8px; font-weight: 550; }
    .foot span:last-child .act { margin-right: -8px; }
    .act:hover { background: var(--wash); color: var(--ink); }
    .act.saved { color: var(--green); }
    .act.saved:hover { color: var(--red); background: none; }
    .act.save { color: var(--blue); }

    /* On-page indicator */
    .pill { position: fixed; left: 0; top: 0; width: max-content; z-index: 2147483646; touch-action: none; user-select: none; display: flex; align-items: center; gap: .56em; /* sized in em: resizing changes the font size */
      background: var(--pill); color: var(--pill-ink); border-radius: 999px; padding: .48em .96em .48em .64em; font-size: 12.5px; font-weight: 550;
      box-shadow: 0 6px 18px -6px var(--shadow); animation: rise .15s ease-out; }
    .pill:hover { background: var(--pill-hover); }
    .pill.dragging { cursor: grabbing; animation: none; box-shadow: 0 14px 30px -8px var(--shadow); }
    .pill.settling { transition: left .18s ease-out, top .18s ease-out; }
    /* Corner targets shown while dragging the pill */
    .zones { position: fixed; inset: 0; z-index: 2147483645; pointer-events: none; }
    .zone { position: absolute; border: 1.5px dashed rgba(128,128,128,.6); border-radius: 999px;
      background: rgba(255,255,255,.35); transition: background .12s, border-color .12s; }
    .zone.tl { left: 10px; top: 10px; } .zone.tr { right: 10px; top: 10px; }
    .zone.bl { left: 10px; bottom: 10px; } .zone.br { right: 10px; bottom: 10px; }
    .zone.near { border-color: var(--ink); background: rgba(255,225,77,.45); }
    .grip { position: absolute; width: 20px; height: 20px; display: grid; place-items: center; opacity: 0; transition: opacity .12s; }
    .grip::after { content: ''; width: 10px; height: 10px; border-radius: 50%; background: var(--marker); border: 2px solid var(--pill); }
    .pill:hover .grip, .pill.resizing .grip { opacity: 1; }
    .pill.dragging .grip { opacity: 0; }
    .grip.tl { left: -6px; top: -6px; cursor: nwse-resize; } .grip.br { right: -6px; bottom: -6px; cursor: nwse-resize; }
    .grip.tr { right: -6px; top: -6px; cursor: nesw-resize; } .grip.bl { left: -6px; bottom: -6px; cursor: nesw-resize; }
    .mark { width: 1.28em; height: .88em; border-radius: .24em; background: var(--marker); transform: skewX(-12deg); }
    .panel .mark { width: 18px; height: 12px; border-radius: 3px; }
    .panel { position: fixed; left: 0; top: 0; z-index: 2147483646; width: 290px; background: var(--sheet);
      border: 1px solid var(--rule); border-radius: 14px; box-shadow: 0 18px 50px -14px var(--shadow);
      animation: rise .15s ease-out; overflow: hidden; }
    .panel header { display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 16px; font-weight: 650; }
    .panel header .theme { margin-left: auto; display: flex; color: var(--pencil); padding: 8px; border-radius: 8px; }
    .panel header .theme:hover { background: var(--wash); color: var(--ink); }
    .panel header .x { color: var(--pencil); width: 32px; height: 32px; margin-left: -8px; font-size: 18px; line-height: 1; border-radius: 8px; }
    .panel header .x:hover { background: var(--wash); color: var(--ink); }
    .panel .hint { padding: 0 16px 16px; color: var(--pencil); font-size: 13px; }
    .panel .primary { display: block; width: calc(100% - 32px); margin: 0 16px 16px; padding: 12px; border-radius: 8px;
      background: var(--ink); color: var(--paper); font-weight: 600; text-align: left; }
    .panel .primary:hover { background: var(--blue); }
    .panel .primary small { display: block; font-weight: 400; opacity: .7; font-size: 12px; }
    .panel .note { margin: -8px 16px 16px; font-size: 12px; color: var(--red); }
    .panel .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; padding: 0 16px;
      border-top: 1px solid var(--rule); }
    .panel select { border: 1px solid var(--rule); border-radius: 8px; height: 32px; padding: 0 8px; background: var(--sheet); }
    .panel .link { color: var(--blue); font-weight: 550; }
    .panel .link:hover { text-decoration: underline; }
    .panel .count { font-weight: 650; }
    .panel footer { display: flex; justify-content: space-between; align-items: center; height: 40px; padding: 0 16px; background: var(--paper);
      border-top: 1px solid var(--rule); font-size: 13px; }
    .panel footer button { color: var(--pencil); }
    .panel footer button:hover { color: var(--ink); text-decoration: underline; }
    @media (prefers-reduced-motion: reduce) { .wrap, .pill, .panel { animation: none; } .pill.settling { transition: none; } }
  `;

  let bubbleLayer = null;
  let dockLayer = null;
  let theme = 'light';

  function setTheme(value) {
    theme = value === 'dark' ? 'dark' : 'light';
    if (!host) return;
    host.dataset.theme = theme;
    const toggle = shadow.querySelector('.theme');
    if (toggle) S.showTheme(toggle, theme);
  }

  function ensureHost() {
    if (host) return;
    host = el('div');
    host.id = 'scrollingo-host';
    host.dir = 'ltr';
    host.lang = 'en';
    host.dataset.theme = theme;
    shadow = host.attachShadow({ mode: 'open' });
    const style = el('style');
    style.textContent = UI_CSS;
    bubbleLayer = el('div', 'ui');
    dockLayer = el('div', 'ui');
    shadow.append(style, bubbleLayer, dockLayer);
    document.documentElement.appendChild(host);
  }

  function hideBubble() {
    bubbleLayer?.replaceChildren();
    bubble = null;
    setHighlight('scrollingo-active', []);
  }

  function positionBubble() {
    if (!bubble) return;
    const { wrap, caret, range } = bubble;
    const rects = [...range.getClientRects()].filter((r) => r.width > 1);
    const anchor = rects[0] || range.getBoundingClientRect();
    if (anchor.bottom < 0 || anchor.top > window.innerHeight) {
      wrap.style.visibility = 'hidden';
      return;
    }
    wrap.style.visibility = '';
    const bw = wrap.offsetWidth;
    const bh = wrap.offsetHeight;
    const center = anchor.left + anchor.width / 2;
    const left = Math.max(8, Math.min(center - bw / 2, window.innerWidth - bw - 8));
    const below = anchor.top < bh + 14;
    caret.classList.toggle('below', below);
    caret.style.setProperty('--caret-x', `${Math.max(12, Math.min(bw - 12, center - left))}px`);
    wrap.style.left = `${left}px`;
    wrap.style.top = `${below ? anchor.bottom + 8 : anchor.top - bh - 8}px`;
  }

  function button(cls, label, title, onClick) {
    const b = el('button', cls, label);
    if (title) b.title = title;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick(b);
    });
    return b;
  }

  async function translateAt(text, range) {
    if (!alive()) return;
    ensureHost();
    setHighlight('scrollingo-hover', []);
    setHighlight('scrollingo-active', range);

    const wrap = el('div', 'wrap');
    const box = el('div', 'bubble');
    const caret = el('div', 'caret');
    const body = el('div', 'status', 'Translating…');
    box.append(body, caret);
    wrap.append(box);
    bubbleLayer.replaceChildren(wrap);
    const mine = { text, range, wrap, caret };
    bubble = mine;
    requestAnimationFrame(positionBubble);

    const context = sentenceFor(range);
    // The site may move to another page while we wait for answers.
    const sourceUrl = location.href;
    const samePage = () => sourceUrl.split('#')[0] === pageUrl();
    const cfg = await chrome.storage.local.get(['targetLang', 'autoSpeak', 'autoSave']);
    const targetLang = cfg.targetLang || 'en';
    if (!pageLang() && context && context !== text) {
      const detected = await translate(context, targetLang, 'auto');
      if (samePage() && !detected.error && detected.sourceLang && detected.sourceLang !== 'auto') detectedLang = detected.sourceLang;
    }
    // Translating "from English to English" is a no-op, so fall back to auto there.
    const from = pageLang();
    const sourceLang = from && from !== targetLang ? from : 'auto';
    const result = await translate(text, targetLang, sourceLang);
    if (bubble !== mine) return; // user clicked something else meanwhile

    if (result.error) {
      body.className = 'status err';
      body.textContent = result.error;
      requestAnimationFrame(positionBubble);
      return;
    }

    const lang = result.sourceLang;
    let chosen = result.translation;
    const trans = el('div', 'trans', chosen);
    body.replaceWith(trans);

    const entry = { word: text, translation: chosen, sourceLanguage: lang, targetLanguage: targetLang, context, sourceUrl };
    const autoSave = cfg.autoSave !== false;
    /** Run a change to the saved words; if it fails, say so in the bubble. */
    const problem = el('div', 'status err', 'Couldn’t save that change. Try again.');
    const attempt = async (job) => {
      let ok = true;
      try {
        await job();
        problem.remove();
      } catch (err) {
        console.warn('[scrollingo]', err.message);
        ok = false;
        box.insertBefore(problem, caret);
      }
      requestAnimationFrame(positionBubble);
      return ok;
    };
    const existing = await findWord(entry);
    let isSaved = !!existing;
    if (existing && (existing.targetLanguage || targetLang) === targetLang) {
      chosen = existing.translation;
      trans.textContent = chosen;
    } else if (existing) {
      // Saved while translating into another language: same card, new translation.
      if (autoSave) await attempt(() => S.change('updateWord', { key: S.wordKey(entry), changes: { translation: chosen, targetLanguage: targetLang } }));
    } else if (autoSave) {
      isSaved = await attempt(() => saveWord(entry));
    }
    if (isSaved && samePage()) markSaved(range, true);
    if (bubble !== mine) return;

    const alts = result.alternatives?.length ? el('div', 'alts') : null;
    if (alts) {
      for (const alt of new Set([result.translation, ...result.alternatives])) {
        alts.append(
          button(alt === chosen ? 'alt on' : 'alt', alt, 'Use this meaning', async (b) => {
            if (isSaved && !(await attempt(() => S.change('updateWord', { key: S.wordKey(entry), changes: { translation: alt, targetLanguage: targetLang } })))) return;
            chosen = alt;
            trans.textContent = alt;
            alts.querySelectorAll('.alt').forEach((x) => x.classList.toggle('on', x === b));
          })
        );
      }
    }

    const foot = el('div', 'foot');
    const saveState = el('span');
    const renderSave = () => {
      // "✓ Saved" turns into "Remove" on hover, so undoing is one click.
      saveState.replaceChildren(
        isSaved
          ? button('act saved', '✓ Saved', 'Remove from your words', async () => {
              if (!(await attempt(() => S.change('removeWord', { key: S.wordKey(entry) })))) return;
              isSaved = false;
              markSaved(range, false);
              renderSave();
            })
          : button('act save', 'Save', 'Save to your words', async () => {
              if (!(await attempt(() => saveWord({ ...entry, translation: chosen })))) return;
              isSaved = true;
              markSaved(range, true);
              renderSave();
            })
      );
    };
    renderSave();
    foot.append(
      el('span', 'lang', `${S.languageName(lang)} to ${S.languageName(targetLang)}`),
      button('act', 'Listen', 'Hear it pronounced', () => speak(text, lang)),
      saveState
    );

    if (alts) box.insertBefore(alts, caret);
    box.insertBefore(foot, caret);
    requestAnimationFrame(positionBubble);
    if (cfg.autoSpeak) speak(text, lang);
  }

  // ── Storage + messaging ────────────────────────────────────────────────────

  async function translate(text, targetLang, sourceLang = 'auto') {
    const key = `${sourceLang}|${targetLang}|${text.toLowerCase()}`;
    if (cache.has(key)) return cache.get(key);
    try {
      const res = await chrome.runtime.sendMessage({ action: 'translate', text, targetLang, sourceLang });
      if (res && !res.error) cache.set(key, res);
      return res || { error: 'No response from extension' };
    } catch {
      return { error: 'Scrollingo was updated. Reload this page to keep using it.' };
    }
  }

  // Chrome loads the voice list lazily; ask early so it's ready by the first click.
  window.speechSynthesis?.getVoices();

  let audioCtx = null;
  let playing = null;
  let lastSpoken = 0;

  /** Play mp3 data through Web Audio, which a page's own security rules can't block. */
  async function playAudio(base64, replaced) {
    try {
      audioCtx ??= new AudioContext();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      const buffer = await audioCtx.decodeAudioData(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer);
      if (replaced()) return true;
      playing = audioCtx.createBufferSource();
      playing.buffer = buffer;
      playing.connect(audioCtx.destination);
      playing.start();
      return true;
    } catch {
      return false;
    }
  }

  async function speak(text, lang) {
    const mine = ++lastSpoken;
    const replaced = () => mine !== lastSpoken; // another word was asked for meanwhile
    window.speechSynthesis?.cancel();
    playing?.stop();
    playing = null;
    if (!alive()) return;
    // The service worker has the Azure key, if there is one. Websites' tabs never load it.
    const res = await chrome.runtime.sendMessage({ action: 'speak', text, lang }).catch(() => null);
    if (replaced() || (res?.audio && (await playAudio(res.audio, replaced)))) return;
    // No Azure key, or it failed: the computer's own voice.
    const { voices = {} } = await chrome.storage.local.get('voices');
    if (replaced() || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = S.ttsTag(lang);
    u.rate = 0.92;
    const voice = S.pickVoice(speechSynthesis.getVoices(), lang, voices[u.lang.split('-')[0]]);
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }

  async function findWord(entry) {
    const { savedWords: list = [] } = await chrome.storage.local.get('savedWords');
    return list.find((w) => S.wordKey(w) === S.wordKey(entry));
  }

  function saveWord(entry) {
    const now = Date.now();
    return S.change('saveWord', {
      entry: {
        ...entry,
        word: entry.word.trim(),
        id: `w-${now}-${Math.random().toString(36).slice(2, 8)}`,
        addedAt: now,
        nextReview: now,
        easeFactor: 2.5,
        interval: 0,
        reviewCount: 0,
      },
    });
  }

  // Scrollingo is on for one page at a time: activeUrl is the page it was
  // turned on for, ignoring #fragments.
  let activeUrl = null;
  const pageUrl = () => location.href.split('#')[0];

  /** Forget the last page's words and language, on sites that change page without loading. */
  function startPage() {
    activeUrl = pageUrl();
    detectedLang = null;
    savedRanges.length = 0;
    hideBubble();
    loadSavedWords();
  }

  function setActive(on) {
    if (active === !!on) return;
    active = !!on;
    activeUrl = active ? pageUrl() : null;
    if (!READER) chrome.runtime.sendMessage({ action: 'activeChanged', active }).catch(() => {});
    renderDock();
    if (active) {
      loadSavedWords();
      pageObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    } else {
      dockOpen = false;
      hideBubble();
      pageObserver.disconnect();
      setHighlight('scrollingo-hover', []);
      setHighlight('scrollingo-saved', []);
    }
  }

  // ── On-page indicator: a small pill that opens a panel ─────────────────────

  let dockOpen = false;

  // Where the pill sits: { corner: 'tl' | 'tr' | 'bl' | 'br' } snapped to a
  // corner, or { x, y } as fractions of the window when dropped anywhere else.
  // Shared by every page, so it stays where you put it.
  let dockPos = { corner: 'br' };
  let pillBox = { w: 140, h: 30 };
  const EDGE = 18;
  const SNAP = 110; // px from a corner that counts as "drop it in the corner"

  // How big the pill is, 1 being normal. Also shared by every page.
  let pillScale = 1;
  const PILL_FONT = 12.5;
  const clampScale = (n) => (Number.isFinite(n) ? Math.min(2.5, Math.max(0.8, n)) : 1);

  function sizePill(scale) {
    pillScale = clampScale(scale);
    const pill = dockLayer?.querySelector('.pill');
    if (!pill) return;
    pill.style.fontSize = `${PILL_FONT * pillScale}px`;
    pillBox = { w: pill.offsetWidth || pillBox.w, h: pill.offsetHeight || pillBox.h };
    placeDock();
  }

  chrome.storage.local.get(['dockPos', 'pillScale']).then(({ dockPos: saved, pillScale: scale }) => {
    sizePill(scale);
    if (saved && (saved.corner || Number.isFinite(saved.x))) {
      dockPos = saved;
      placeDock();
    }
  });

  function cornerXY(corner, w, h) {
    return {
      x: corner[1] === 'l' ? EDGE : innerWidth - w - EDGE,
      y: corner[0] === 't' ? EDGE : innerHeight - h - EDGE,
    };
  }

  function clampXY(x, y, w, h) {
    return {
      x: Math.min(Math.max(x, 4), Math.max(4, innerWidth - w - 4)),
      y: Math.min(Math.max(y, 4), Math.max(4, innerHeight - h - 4)),
    };
  }

  /** Top-left of the pill for the saved position. */
  function pillXY() {
    const { w, h } = pillBox;
    const at = dockPos.corner ? cornerXY(dockPos.corner, w, h) : { x: dockPos.x * innerWidth, y: dockPos.y * innerHeight };
    return clampXY(at.x, at.y, w, h);
  }

  /** Put the pill (or the open panel) where it belongs; the panel opens toward the middle of the window. */
  function placeDock() {
    const node = dockLayer?.querySelector('.pill, .panel');
    if (!node || node.classList.contains('dragging')) return;
    const p = pillXY();
    if (node.classList.contains('pill')) {
      node.style.left = `${p.x}px`;
      node.style.top = `${p.y}px`;
      // The handle goes on the corner facing the middle of the window.
      const grip = node.querySelector('.grip');
      if (!node.classList.contains('resizing')) {
        grip.className = `grip ${p.y + pillBox.h / 2 > innerHeight / 2 ? 't' : 'b'}${p.x + pillBox.w / 2 > innerWidth / 2 ? 'l' : 'r'}`;
      }
      return;
    }
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    const right = p.x + pillBox.w / 2 > innerWidth / 2;
    const bottom = p.y + pillBox.h / 2 > innerHeight / 2;
    const at = clampXY(right ? p.x + pillBox.w - w : p.x, bottom ? p.y + pillBox.h - h : p.y, w, h);
    node.style.left = `${at.x}px`;
    node.style.top = `${at.y}px`;
  }

  function nearestCorner(x, y, w, h) {
    let best = null;
    for (const corner of ['tl', 'tr', 'bl', 'br']) {
      const c = cornerXY(corner, w, h);
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < SNAP && (!best || d < best.d)) best = { corner, d };
    }
    return best?.corner || null;
  }

  /** Drag the pill anywhere; drop it near a corner and it snaps there. */
  function makeDraggable(pill) {
    let start = null;
    let zones = null;
    pill.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const r = pill.getBoundingClientRect();
      start = { px: e.clientX, py: e.clientY, x: r.left, y: r.top, moved: false };
      pill.setPointerCapture(e.pointerId);
    });
    pill.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.px;
      const dy = e.clientY - start.py;
      if (!start.moved && Math.hypot(dx, dy) < 5) return;
      if (!start.moved) {
        start.moved = true;
        pill.classList.add('dragging');
        zones = el('div', 'zones');
        for (const corner of ['tl', 'tr', 'bl', 'br']) {
          const zone = el('div', `zone ${corner}`);
          zone.style.width = `${pillBox.w + 16}px`;
          zone.style.height = `${pillBox.h + 16}px`;
          zones.append(zone);
        }
        dockLayer.append(zones);
      }
      const at = clampXY(start.x + dx, start.y + dy, pillBox.w, pillBox.h);
      pill.style.left = `${at.x}px`;
      pill.style.top = `${at.y}px`;
      const near = nearestCorner(at.x, at.y, pillBox.w, pillBox.h);
      zones.querySelectorAll('.zone').forEach((z) => z.classList.toggle('near', z.classList.contains(near)));
    });
    const end = () => {
      if (!start) return;
      const wasDrag = start.moved;
      start = null;
      zones?.remove();
      zones = null;
      if (!wasDrag) return;
      pill.classList.remove('dragging');
      const r = pill.getBoundingClientRect();
      const corner = nearestCorner(r.left, r.top, r.width, r.height);
      dockPos = corner ? { corner } : { x: r.left / innerWidth, y: r.top / innerHeight };
      pill.classList.add('settling');
      placeDock();
      setTimeout(() => pill.classList.remove('settling'), 200);
      if (alive()) chrome.storage.local.set({ dockPos });
      // The click that ends a drag shouldn't open the panel.
      const swallow = (e) => e.stopImmediatePropagation();
      pill.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => pill.removeEventListener('click', swallow, { capture: true }), 0);
    };
    pill.addEventListener('pointerup', end);
    pill.addEventListener('pointercancel', end);
  }

  /** Drag the handle to resize the pill; the opposite corner stays put. Double-click resets it. */
  function makeResizable(pill) {
    const grip = el('span', 'grip');
    grip.title = 'Drag to resize. Double-click to reset.';
    let start = null;
    const resize = (scale, box, left, top) => {
      sizePill(scale);
      if (dockPos.corner) return; // snapped: it grows out of its corner
      const at = clampXY(left ? box.right - pillBox.w : box.left, top ? box.bottom - pillBox.h : box.top, pillBox.w, pillBox.h);
      dockPos = { x: at.x / innerWidth, y: at.y / innerHeight };
      placeDock();
    };
    const save = () => alive() && chrome.storage.local.set({ pillScale, dockPos });
    const side = () => [/[tb]l/.test(grip.className), /t[lr]/.test(grip.className)];

    grip.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); // don't move the pill
      if (e.button !== 0) return;
      const [left, top] = side();
      start = { px: e.clientX, py: e.clientY, scale: pillScale, box: pill.getBoundingClientRect(), left, top };
      pill.classList.add('resizing');
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener('pointermove', (e) => {
      if (!start) return;
      const grown = (e.clientX - start.px) * (start.left ? -1 : 1) + (e.clientY - start.py) * (start.top ? -1 : 1);
      resize((start.scale * (start.box.width + grown)) / start.box.width, start.box, start.left, start.top);
    });
    const end = () => {
      if (!start) return;
      const changed = start.scale !== pillScale;
      start = null;
      pill.classList.remove('resizing');
      placeDock();
      if (changed) save();
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    grip.addEventListener('lostpointercapture', end);
    grip.addEventListener('click', (e) => e.stopPropagation()); // don't open the panel
    grip.addEventListener('dblclick', () => {
      resize(1, pill.getBoundingClientRect(), ...side());
      save();
    });
    pill.append(grip);
  }

  async function renderDock() {
    if (!active || READER) {
      dockLayer?.replaceChildren();
      return;
    }
    ensureHost();
    if (!dockOpen) {
      const pill = button('pill', '', 'Scrollingo is on. Click for options.', () => {
        dockOpen = true;
        renderDock();
      });
      pill.append(el('span', 'mark'), document.createTextNode('Scrollingo is on'));
      pill.title = 'Click for options. Drag to move it.';
      makeDraggable(pill);
      makeResizable(pill);
      dockLayer.replaceChildren(pill);
      sizePill(pillScale);
      return;
    }

    const cfg = await chrome.storage.local.get(['targetLang', 'savedWords']);
    const words = cfg.savedWords || [];
    const due = words.filter((w) => S.isDue(w)).length;
    const panel = el('div', 'panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Scrollingo');

    const header = el('header');
    const themeButton = button('theme', '', null, () => S.toggleTheme(theme));
    S.showTheme(themeButton, theme);
    header.append(
      el('span', 'mark'),
      el('span', '', 'Scrollingo is on'),
      themeButton,
      button('x', '×', 'Close', () => {
        dockOpen = false;
        renderDock();
      })
    );

    const hint = el('div', 'hint', 'Click a word to translate it. Drag across words for a phrase. Alt+click translates a link.');

    const readLabel = el('span', '', 'Read this page in Scrollingo');
    const readSub = el('small', '', 'Opens just the article text in a new tab, without menus or ads');
    const read = button('primary', '', null, async () => {
      read.disabled = true;
      readLabel.textContent = 'Opening the reader…';
      panel.querySelector('.note')?.remove();
      const res = alive()
        ? await chrome.runtime.sendMessage({ action: 'importPage' }).catch(() => ({ error: 'Reload this page, then try again.' }))
        : { error: 'Scrollingo was updated. Reload this page, then try again.' };
      read.disabled = false;
      readLabel.textContent = 'Read this page in Scrollingo';
      if (res?.error) read.after(el('div', 'note', res.error));
      else {
        dockOpen = false;
        renderDock();
      }
    });
    read.append(readLabel, readSub);

    const langRow = el('label', 'row');
    const select = el('select');
    for (const [code, name] of S.LANGUAGES) select.add(new Option(name, code));
    select.value = cfg.targetLang || 'en';
    select.addEventListener('change', () => chrome.storage.local.set({ targetLang: select.value }));
    langRow.append(el('span', '', 'Translate into'), select);

    const reviewRow = el('div', 'row');
    const countText = el('span');
    countText.append(el('span', 'count', String(words.length)), document.createTextNode(` word${words.length === 1 ? '' : 's'} saved`));
    reviewRow.append(
      countText,
      button('link', due ? `Review ${due}` : 'See words', null, () =>
        chrome.runtime.sendMessage({ action: 'openApp', view: due ? 'review' : 'words' })
      )
    );

    const footer = el('footer');
    footer.append(
      button('', 'Turn off', null, () => setActive(false)),
      button('', 'Library', null, () => chrome.runtime.sendMessage({ action: 'openApp', view: 'library' })),
      button('', 'Settings', null, () => chrome.runtime.sendMessage({ action: 'openSettings' }))
    );

    panel.append(header, hint, read, langRow, reviewRow, footer);
    dockLayer.replaceChildren(panel);
    placeDock();
  }

  // ── Reading-mode import: pull the article text out of this page ────────────

  function extractPage() {
    const root =
      document.querySelector('article') ||
      document.querySelector('main, [role="main"]') ||
      document.body;
    const skip = 'nav, header, footer, aside, form, figure, script, style, noscript, button, [aria-hidden="true"], .comments, #comments';
    const blocks = [];
    for (const node of root.querySelectorAll('h1, h2, h3, p, li, blockquote')) {
      if (node.closest(skip) || node.offsetParent === null) continue;
      if (node.matches('li') && node.querySelector('p')) continue; // counted via its <p>
      const text = node.innerText.replace(/\s+/g, ' ').trim();
      const isHeading = /^H[1-3]$/.test(node.tagName);
      if (text && (isHeading || text.length > 30) && blocks[blocks.length - 1] !== text) blocks.push(text);
    }
    const title =
      document.querySelector('meta[property="og:title"]')?.content ||
      document.querySelector('h1')?.innerText?.trim() ||
      document.title;
    // The article heading usually repeats the title.
    if (blocks[0] && title && blocks[0] === title.trim()) blocks.shift();
    return {
      title: (title || location.hostname).slice(0, 200),
      content: blocks.join('\n\n').slice(0, 100_000),
      language: pageLang(),
      url: location.href,
    };
  }

  // ── Events ─────────────────────────────────────────────────────────────────

  let hoverFrame = 0;
  document.addEventListener(
    'mousemove',
    (e) => {
      if (!active || e.buttons || insideUI(e.target)) return;
      cancelAnimationFrame(hoverFrame);
      hoverFrame = requestAnimationFrame(() => {
        const hit = wordAtPoint(e.clientX, e.clientY);
        setHighlight('scrollingo-hover', hit && !(bubble && bubble.text === hit.text) ? hit.range : []);
      });
    },
    { passive: true }
  );

  document.addEventListener(
    'mousedown',
    (e) => {
      mouseDown = { x: e.clientX, y: e.clientY };
      if (dockOpen && !insideUI(e.target)) {
        dockOpen = false;
        renderDock();
      }
      if (active && bubble && !insideUI(e.target)) hideBubble();
    },
    true
  );

  document.addEventListener(
    'mouseup',
    (e) => {
      if (!active || e.button !== 0 || insideUI(e.target) || blocked(e.target)) return;
      const dragged = mouseDown && Math.hypot(e.clientX - mouseDown.x, e.clientY - mouseDown.y) > 5;
      const onLink = !!elementOf(e.target)?.closest('a[href]');
      if (onLink && !dragged && !e.altKey) return; // plain click on a link: let it navigate

      // Let the browser finish updating the selection first.
      setTimeout(() => {
        const sel = window.getSelection();
        if (dragged) {
          const text = sel && !sel.isCollapsed ? sel.toString().replace(/\s+/g, ' ').trim() : '';
          if (text && text.length <= 300) {
            const range = sel.getRangeAt(0).cloneRange();
            const part = readingPart(range.startContainer);
            if (!part || part !== readingPart(range.endContainer)) return;
            sel.removeAllRanges();
            translateAt(text, range);
          }
          return;
        }
        if (e.detail > 1) return; // double/triple click: leave native selection alone
        const hit = wordAtPoint(e.clientX, e.clientY);
        if (hit) translateAt(hit.text, hit.range);
      }, 0);
    },
    true
  );

  // Alt+click on a link translates instead of navigating.
  document.addEventListener(
    'click',
    (e) => {
      if (active && e.altKey && elementOf(e.target)?.closest('a[href]')) e.preventDefault();
    },
    true
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && bubble) hideBubble();
  });

  window.addEventListener('scroll', () => bubble && positionBubble(), { capture: true, passive: true });
  window.addEventListener('resize', () => {
    if (bubble) positionBubble();
    placeDock();
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.action === 'ping') sendResponse({ ok: true, active });
    else if (msg.action === 'toggle') {
      if (!READER) setActive(!active);
      sendResponse({ ok: true, active });
    } else if (msg.action === 'urlChanged') {
      if (!active || READER) return;
      if (!alwaysOn && activeUrl !== pageUrl()) setActive(false);
      else {
        chrome.runtime.sendMessage({ action: 'activeChanged', active }).catch(() => {});
        if (activeUrl !== pageUrl()) startPage();
      }
    } else if (msg.action === 'extract') {
      sendResponse(extractPage());
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.dockPos?.newValue) {
      dockPos = changes.dockPos.newValue;
      placeDock();
    }
    if (changes.pillScale) sizePill(changes.pillScale.newValue);
    if (changes.theme) setTheme(changes.theme.newValue);
    if (changes.alwaysOn) {
      alwaysOn = !!changes.alwaysOn.newValue;
      if (!READER) setActive(alwaysOn);
    }
    if (changes.savedWords && active) {
      loadSavedWords();
      if (dockOpen) renderDock();
    }
  });

  // ── Startup ────────────────────────────────────────────────────────────────

  let alwaysOn = false;
  chrome.storage.local.get(['alwaysOn', 'theme']).then((cfg) => {
    setTheme(cfg.theme);
    alwaysOn = !!cfg.alwaysOn;
    if (READER || alwaysOn) setActive(true);
  });

  // A page restored from the back/forward cache keeps its state, but the
  // toolbar badge was cleared when the tab navigated away.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && active && !READER) chrome.runtime.sendMessage({ action: 'activeChanged', active }).catch(() => {});
  });
})();
