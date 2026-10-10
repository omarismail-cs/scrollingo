(() => {
  'use strict';
  if (window.__scrollingoLoaded) return;
  window.__scrollingoLoaded = true;

  const S = globalThis.SCROLLINGO;
  const WORD_CHAR = /[\p{L}\p{M}\p{N}'’]/u;
  const WORD_RE = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu;
  // Form controls, media and editable areas are left alone so the page keeps working.
  // Links are translatable with Alt+click; a plain click still follows the link.
  const NO_TRANSLATE =
    'input, textarea, select, button, [contenteditable=""], [contenteditable="true"], iframe, canvas, svg, video, audio, script, style, noscript';
  const BLOCK = 'p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, dd, dt, figcaption, article, section, div';
  const SENTENCE_END = /[.!?。！？…]/;
  const HAS_HIGHLIGHTS = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function';

  // Set by reader.html: the extension's own reading page is always clickable.
  const READER = !!window.SCROLLINGO_READER;
  const cache = new Map();
  // Single words are often mis-detected (Spanish "libro" comes back as Italian),
  // so we translate in the page's language: <html lang>, or detected from a sentence.
  let pageLang = (document.documentElement.lang || '').toLowerCase().split(/[-_]/)[0] || null;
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
          n.textContent.trim() && !blocked(n) && n.parentElement.offsetParent !== null
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_REJECT,
      });
      for (let node = walker.nextNode(); node && ranges.length < 2000; node = walker.nextNode()) {
        for (const m of node.textContent.matchAll(WORD_RE)) {
          const sentences = savedHere.get(m[0].toLowerCase());
          if (!sentences) continue;
          const r = new Range();
          r.setStart(node, m.index);
          r.setEnd(node, m.index + m[0].length);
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
    if (!node || node.nodeType !== Node.TEXT_NODE || blocked(node)) return null;

    const text = node.textContent || '';
    let s = caret.startOffset;
    let e = caret.startOffset;
    while (s > 0 && WORD_CHAR.test(text[s - 1])) s--;
    while (e < text.length && WORD_CHAR.test(text[e])) e++;
    while (s < e && /['’]/.test(text[s])) s++;
    while (e > s && /['’]/.test(text[e - 1])) e--;
    if (s === e || e - s > 60) return null;

    const range = document.createRange();
    range.setStart(node, s);
    range.setEnd(node, e);
    // caretRangeFromPoint snaps to the nearest text even in empty space; make sure we're on it.
    const onWord = [...range.getClientRects()].some(
      (r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1
    );
    return onWord ? { text: text.slice(s, e), range } : null;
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
    while (s > 0 && !(SENTENCE_END.test(text[s - 1]) && /\s/.test(text[s] || ' '))) s--;
    let e = at + len;
    while (e < text.length && !SENTENCE_END.test(text[e])) e++;
    while (e < text.length && /[.!?。！？…"'»”)]/.test(text[e])) e++;
    const clean = (str) => str.replace(/\s+/g, ' ').trim();
    const sentence = clean(text.slice(s, e));
    return sentence.length > 300 ? clean(text.slice(Math.max(0, at - 120), at + len + 120)) : sentence;
  }

  // ── Inline translation bubble ──────────────────────────────────────────────

  // Same palette as the web app: paper, ink, ballpoint blue, and the yellow marker.
  const UI_CSS = `
    /* all: initial skips direction, so RTL pages would mirror the UI without the second rule. */
    :host { all: initial !important; direction: ltr !important; unicode-bidi: isolate !important; }
    .ui { direction: ltr; text-align: left; writing-mode: horizontal-tb; letter-spacing: normal; word-spacing: normal;
      text-transform: none; font-style: normal; font-weight: 400; line-height: 1.4; white-space: normal; }
    * { box-sizing: border-box; }
    .ui { font: 14px/1.4 ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #191c2e;
      -webkit-font-smoothing: antialiased; }
    button, select { font: inherit; color: inherit; }
    button { cursor: pointer; border: 0; background: none; padding: 0; }
    :focus-visible { outline: 2px solid #2f45c4; outline-offset: 2px; border-radius: 4px; }

    /* Translation bubble */
    .wrap { position: fixed; z-index: 2147483647; animation: rise .12s ease-out; }
    @keyframes rise { from { opacity: 0; transform: translateY(4px); } }
    .bubble { position: relative; width: max-content; min-width: 150px; max-width: 320px; background: #fff;
      border: 1px solid #e3e2db; border-radius: 12px; padding: 10px 14px 8px;
      box-shadow: 0 10px 30px -8px rgba(25,28,46,.3); }
    .caret { position: absolute; left: var(--caret-x, 50%); bottom: -7px; width: 12px; height: 12px; margin-left: -6px;
      background: #fff; border-right: 1px solid #e3e2db; border-bottom: 1px solid #e3e2db; transform: rotate(45deg); }
    .caret.below { bottom: auto; top: -7px; border: 0; border-left: 1px solid #e3e2db; border-top: 1px solid #e3e2db; }
    /* Translations into Arabic or Hebrew still read right to left inside the LTR bubble. */
    .trans, .alt { unicode-bidi: plaintext; }
    .trans { font-size: 17px; font-weight: 650; line-height: 1.3; word-break: break-word; }
    .status { color: #646879; font-size: 13px; }
    .status.err { color: #c4362c; }
    .alts { display: flex; flex-wrap: wrap; column-gap: 12px; row-gap: 2px; margin-top: 4px; font-size: 13px; }
    .alt { color: #646879; }
    .alt:hover { color: #191c2e; }
    .alt.on { color: #191c2e; font-weight: 550; text-decoration: underline 3px #ffe14d; text-underline-offset: 4px; }
    .foot { display: flex; align-items: center; gap: 4px; margin-top: 8px; padding-top: 6px; border-top: 1px solid #e3e2db;
      color: #646879; font-size: 12px; }
    .foot .lang { margin-right: auto; padding-right: 8px; white-space: nowrap; }
    .act { border-radius: 5px; padding: 3px 6px; font-weight: 550; }
    .act:hover { background: #f1f1ec; color: #191c2e; }
    .act.saved { color: #2f7d4f; }
    .act.saved:hover { color: #c4362c; background: none; }
    .act.save { color: #2f45c4; }

    /* On-page indicator */
    .pill { position: fixed; left: 0; top: 0; z-index: 2147483646; touch-action: none; user-select: none; display: flex; align-items: center; gap: 7px;
      background: #191c2e; color: #fafaf7; border-radius: 999px; padding: 6px 12px 6px 8px; font-size: 12.5px; font-weight: 550;
      box-shadow: 0 6px 18px -6px rgba(25,28,46,.5); animation: rise .15s ease-out; }
    .pill:hover { background: #24283f; }
    .pill.dragging { cursor: grabbing; animation: none; box-shadow: 0 14px 30px -8px rgba(25,28,46,.55); }
    .pill.settling { transition: left .18s ease-out, top .18s ease-out; }
    /* Corner targets shown while dragging the pill */
    .zones { position: fixed; inset: 0; z-index: 2147483645; pointer-events: none; }
    .zone { position: absolute; width: 156px; height: 46px; border: 1.5px dashed rgba(25,28,46,.25); border-radius: 999px;
      background: rgba(255,255,255,.35); transition: background .12s, border-color .12s; }
    .zone.tl { left: 10px; top: 10px; } .zone.tr { right: 10px; top: 10px; }
    .zone.bl { left: 10px; bottom: 10px; } .zone.br { right: 10px; bottom: 10px; }
    .zone.near { border-color: #191c2e; background: rgba(255,225,77,.45); }
    .mark { width: 16px; height: 11px; border-radius: 3px; background: #ffe14d; transform: skewX(-12deg); }
    .panel .mark { width: 18px; height: 12px; border-radius: 3px; }
    .panel { position: fixed; left: 0; top: 0; z-index: 2147483646; width: 290px; background: #fff;
      border: 1px solid #e3e2db; border-radius: 14px; box-shadow: 0 18px 50px -14px rgba(25,28,46,.45);
      animation: rise .15s ease-out; overflow: hidden; }
    .panel header { display: flex; align-items: center; gap: 8px; padding: 12px 14px 10px; font-weight: 650; }
    .panel header .x { margin-left: auto; color: #646879; font-size: 18px; line-height: 1; padding: 2px 6px; border-radius: 5px; }
    .panel header .x:hover { background: #f1f1ec; color: #191c2e; }
    .panel .hint { padding: 0 14px 12px; color: #646879; font-size: 13px; }
    .panel .primary { display: block; width: calc(100% - 28px); margin: 0 14px 12px; padding: 10px 12px; border-radius: 9px;
      background: #191c2e; color: #fafaf7; font-weight: 600; text-align: left; }
    .panel .primary:hover { background: #2f45c4; }
    .panel .primary small { display: block; font-weight: 400; opacity: .7; font-size: 12px; }
    .panel .note { margin: -4px 14px 12px; font-size: 12px; color: #c4362c; }
    .panel .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 9px 14px;
      border-top: 1px solid #e3e2db; }
    .panel select { border: 1px solid #e3e2db; border-radius: 6px; padding: 3px 6px; background: #fff; }
    .panel .link { color: #2f45c4; font-weight: 550; }
    .panel .link:hover { text-decoration: underline; }
    .panel .count { font-weight: 650; }
    .panel footer { display: flex; justify-content: space-between; padding: 9px 14px; background: #fafaf7;
      border-top: 1px solid #e3e2db; font-size: 13px; }
    .panel footer button { color: #646879; }
    .panel footer button:hover { color: #191c2e; text-decoration: underline; }
    @media (prefers-reduced-motion: reduce) { .wrap, .pill, .panel { animation: none; } .pill.settling { transition: none; } }
  `;

  let bubbleLayer = null;
  let dockLayer = null;

  function ensureHost() {
    if (host) return;
    host = el('div');
    host.id = 'scrollingo-host';
    host.dir = 'ltr';
    host.lang = 'en';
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
    // Scrollingo's reader sets the language after this script has loaded.
    if (!pageLang) pageLang = (document.documentElement.lang || '').toLowerCase().split(/[-_]/)[0] || null;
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
    const cfg = await chrome.storage.local.get(['targetLang', 'autoSpeak', 'autoSave']);
    const targetLang = cfg.targetLang || 'en';
    if (!pageLang && context && context !== text) {
      const detected = await translate(context, targetLang, 'auto');
      if (!detected.error && detected.sourceLang && detected.sourceLang !== 'auto') pageLang = detected.sourceLang;
    }
    // Translating "from English to English" is a no-op, so fall back to auto there.
    const sourceLang = pageLang && pageLang !== targetLang ? pageLang : 'auto';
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

    const entry = { word: text, translation: chosen, sourceLanguage: lang, targetLanguage: targetLang, context };
    const autoSave = cfg.autoSave !== false;
    const existing = await findWord(entry);
    let isSaved = !!existing;
    if (existing) {
      chosen = existing.translation;
      trans.textContent = chosen;
    } else if (autoSave) {
      await saveWord(entry);
      isSaved = true;
    }
    if (isSaved) markSaved(range, true);

    const alts = el('div', 'alts');
    for (const alt of [result.translation, ...(result.alternatives || [])].filter((a, i, all) => all.indexOf(a) === i)) {
      if (result.alternatives?.length) {
        alts.append(
          button(alt === chosen ? 'alt on' : 'alt', alt, 'Use this meaning', async (b) => {
            chosen = alt;
            trans.textContent = alt;
            alts.querySelectorAll('.alt').forEach((x) => x.classList.toggle('on', x === b));
            if (isSaved) await updateWord(entry, { translation: alt });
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
              await removeWord(entry);
              isSaved = false;
              markSaved(range, false);
              renderSave();
            })
          : button('act save', 'Save', 'Save to your words', async () => {
              await saveWord({ ...entry, translation: chosen });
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

    box.insertBefore(alts, caret);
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

  /** Play mp3 data through Web Audio, which a page's own security rules can't block. */
  async function playAudio(base64) {
    try {
      audioCtx ??= new AudioContext();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      const buffer = await audioCtx.decodeAudioData(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer);
      playing?.stop();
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
    window.speechSynthesis?.cancel();
    const { voices = {}, azureKey, azureRegion } = alive() ? await chrome.storage.local.get(['voices', 'azureKey', 'azureRegion']) : {};
    if (azureKey && azureRegion) {
      const res = await chrome.runtime.sendMessage({ action: 'speak', text, lang }).catch(() => null);
      if (res?.audio && (await playAudio(res.audio))) return;
    }
    // No Azure key, or it failed: the computer's own voice.
    if (!window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = S.ttsTag(lang);
    u.rate = 0.92;
    const voice = S.pickVoice(speechSynthesis.getVoices(), lang, voices[u.lang.split('-')[0]]);
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }

  async function getWords() {
    const { savedWords: list = [] } = await chrome.storage.local.get('savedWords');
    return list;
  }

  async function findWord(entry) {
    const key = S.wordKey(entry);
    return (await getWords()).find((w) => S.wordKey(w) === key);
  }

  async function saveWord(entry) {
    const list = await getWords();
    if (list.some((w) => S.wordKey(w) === S.wordKey(entry))) return;
    const now = Date.now();
    list.push({
      ...entry,
      word: entry.word.trim(),
      id: `w-${now}-${Math.random().toString(36).slice(2, 8)}`,
      addedAt: now,
      nextReview: now,
      easeFactor: 2.5,
      interval: 0,
      reviewCount: 0,
      sourceUrl: location.href,
    });
    await chrome.storage.local.set({ savedWords: list });
  }

  async function updateWord(entry, changes) {
    const key = S.wordKey(entry);
    const list = (await getWords()).map((w) => (S.wordKey(w) === key ? { ...w, ...changes } : w));
    await chrome.storage.local.set({ savedWords: list });
  }

  async function removeWord(entry) {
    const key = S.wordKey(entry);
    await chrome.storage.local.set({ savedWords: (await getWords()).filter((w) => S.wordKey(w) !== key) });
  }

  // Scrollingo is on for one page at a time: activeUrl is the page it was
  // turned on for, ignoring #fragments.
  let activeUrl = null;
  const pageUrl = () => location.href.split('#')[0];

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

  chrome.storage.local.get('dockPos').then(({ dockPos: saved }) => {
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
    if (dockPos.corner) return cornerXY(dockPos.corner, w, h);
    return clampXY(dockPos.x * innerWidth, dockPos.y * innerHeight, w, h);
  }

  /** Put the pill (or the open panel) where it belongs; the panel opens toward the middle of the window. */
  function placeDock() {
    const node = dockLayer?.querySelector('.pill, .panel');
    if (!node || node.classList.contains('dragging')) return;
    const p = pillXY();
    if (node.classList.contains('pill')) {
      node.style.left = `${p.x}px`;
      node.style.top = `${p.y}px`;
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
        for (const corner of ['tl', 'tr', 'bl', 'br']) zones.append(el('div', `zone ${corner}`));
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
      dockLayer.replaceChildren(pill);
      pillBox = { w: pill.offsetWidth || pillBox.w, h: pill.offsetHeight || pillBox.h };
      placeDock();
      return;
    }

    const cfg = await chrome.storage.local.get(['targetLang', 'savedWords']);
    const words = cfg.savedWords || [];
    const due = words.filter((w) => S.isDue(w)).length;
    const panel = el('div', 'panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Scrollingo');

    const header = el('header');
    header.append(
      el('span', 'mark'),
      el('span', '', 'Scrollingo is on'),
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
        chrome.runtime.sendMessage({ action: 'openApp', path: due ? '/flashcards' : '/vocabulary' })
      )
    );

    const footer = el('footer');
    footer.append(
      button('', 'Turn off', null, () => setActive(false)),
      button('', 'Library', null, () => chrome.runtime.sendMessage({ action: 'openApp', path: '/' })),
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
      language: pageLang,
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
    if (msg.action === 'ping' || msg.action === 'getState') sendResponse({ ok: true, active });
    else if (msg.action === 'toggle') {
      if (!isAppPage && !READER) setActive(!active);
      sendResponse({ ok: true, active });
    } else if (msg.action === 'urlChanged') {
      if (!active || READER) return;
      if (!alwaysOn && activeUrl !== pageUrl()) setActive(false);
      else chrome.runtime.sendMessage({ action: 'activeChanged', active }).catch(() => {});
    }
    else if (msg.action === 'extract') {
      sendResponse(extractPage());
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.dockPos?.newValue) {
      dockPos = changes.dockPos.newValue;
      placeDock();
    }
    if (changes.alwaysOn) {
      alwaysOn = !!changes.alwaysOn.newValue;
      if (!isAppPage && !READER) setActive(alwaysOn);
    }
    if (changes.savedWords && active) {
      loadSavedWords();
      if (dockOpen) renderDock();
    }
  });

  // ── Startup: auto-activate, and sync with the Scrollingo web app ───────────

  // On the Scrollingo web app itself we only sync; its reader does the translating.
  let isAppPage = false;
  let alwaysOn = false;
  chrome.storage.local.get(['alwaysOn', 'appUrl']).then((cfg) => {
    alwaysOn = !!cfg.alwaysOn;
    try {
      isAppPage = location.origin === new URL(cfg.appUrl || S.DEFAULT_APP_URL).origin;
    } catch {}
    if (READER) setActive(true);
    else if (isAppPage) startBridge();
    else if (alwaysOn) setActive(true);
  });

  // A page restored from the back/forward cache keeps its state, but the
  // toolbar badge was cleared when the tab navigated away.
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && active && !READER) chrome.runtime.sendMessage({ action: 'activeChanged', active }).catch(() => {});
  });

  // The web app (components/ExtensionBridge.tsx) and this script exchange
  // vocabulary and page imports via window.postMessage, only on the app's origin.
  function startBridge() {
    const post = (type, payload) => window.postMessage({ source: 'scrollingo-ext', type, ...payload }, location.origin);
    const sendWords = async () => alive() && post('words', { words: await getWords() });
    // pendingImports: pages read in the extension, added to the library quietly.
    // pendingImport: a page the user asked to open in the app right now.
    const sendImport = async () => {
      if (!alive()) return;
      const { pendingImport, pendingImports = [] } = await chrome.storage.local.get(['pendingImport', 'pendingImports']);
      if (pendingImports.length) {
        await chrome.storage.local.remove('pendingImports');
        for (const doc of pendingImports) post('import', { doc, open: false });
      }
      if (pendingImport) {
        await chrome.storage.local.remove('pendingImport');
        post('import', { doc: pendingImport, open: true });
      }
    };

    window.addEventListener('message', async (e) => {
      if (e.source !== window || e.origin !== location.origin || e.data?.source !== 'scrollingo-app') return;
      if (e.data.type === 'hello') {
        sendWords();
        sendImport();
      }
      if (e.data.type === 'vocab' && Array.isArray(e.data.words) && alive()) {
        // The app is the source of truth once it has merged our words.
        const current = await getWords();
        if (JSON.stringify(current) !== JSON.stringify(e.data.words)) {
          await chrome.storage.local.set({ savedWords: e.data.words });
        }
      }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes.savedWords) sendWords();
      if (changes.pendingImport?.newValue || changes.pendingImports?.newValue?.length) sendImport();
    });
    sendWords();
  }
})();
