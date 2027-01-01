importScripts('shared.js');

// Click the toolbar icon (or Alt+S) to turn Scrollingo on for the page in that
// tab only. Other tabs stay off, and leaving the page turns it off again, unless
// "Turn on everywhere" is switched on in Settings (alwaysOn).

chrome.runtime.onInstalled.addListener(async () => {
  const cfg = await chrome.storage.local.get(['alwaysOn', 'targetLang', 'autoSpeak', 'autoSave']);
  const defaults = {};
  if (cfg.alwaysOn === undefined) defaults.alwaysOn = false;
  if (!cfg.targetLang) defaults.targetLang = 'en';
  if (cfg.autoSpeak === undefined) defaults.autoSpeak = false;
  if (cfg.autoSave === undefined) defaults.autoSave = true;
  if (Object.keys(defaults).length) await chrome.storage.local.set(defaults);
  // Left over from older versions. Pages in pendingImports were copies of library entries.
  await chrome.storage.local.remove(['autoActivate', 'enabled', 'appUrl', 'pendingImport', 'pendingImports']);

  // The oldest versions kept only the last page opened in the reader.
  const { readerDoc } = await chrome.storage.local.get('readerDoc');
  if (readerDoc?.content) {
    await changeList('library', (list) => readerDoc.url && list.some((d) => d.url === readerDoc.url) ? list : [...list, { importedAt: Date.now(), ...readerDoc, id: 'd-old' }]);
  }
  await chrome.storage.local.remove('readerDoc');

  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: 'scrollingo-import', title: 'Read this page in Scrollingo', contexts: ['page'] });
  chrome.contextMenus.create({ id: 'scrollingo-library', title: 'My library', contexts: ['action'] });
  chrome.contextMenus.create({ id: 'scrollingo-review', title: 'Review my words', contexts: ['action'] });
  await chrome.action.setBadgeText({ text: '' });
  await chrome.action.setTitle({ title: 'Turn Scrollingo on for this page' });
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !/^https?:/.test(tab.url || '')) return;
  try {
    // Pages opened before the extension was installed don't have the script yet.
    await ensureContentScript(tab.id);
    await chrome.tabs.sendMessage(tab.id, { action: 'toggle' });
  } catch (err) {
    console.warn('[scrollingo]', err.message);
  }
});

// The dot on the icon belongs to one tab and one page: clear it as soon as the tab starts
// loading something else. The content script on the new page sets it again if
// it turns on there.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') showActive(tabId, false);
  // Single-page sites change the address without loading; tell the page so it
  // can turn off when it has moved to a different page.
  if (info.url) chrome.tabs.sendMessage(tabId, { action: 'urlChanged' }).catch(() => {});
});

const ICON_SIZES = [16, 32, 48];
const ICON_PATHS = Object.fromEntries(ICON_SIZES.map((s) => [s, `icons/icon${s}.png`]));
let onIcons = null;

/** The toolbar icon with a small yellow dot in the corner, for tabs where Scrollingo is on. */
function iconsWithDot() {
  if (onIcons) return onIcons;
  onIcons = Promise.all(
    ICON_SIZES.map(async (size) => {
      const bitmap = await createImageBitmap(await (await fetch(chrome.runtime.getURL(ICON_PATHS[size]))).blob());
      const ctx = new OffscreenCanvas(size, size).getContext('2d');
      ctx.drawImage(bitmap, 0, 0, size, size);
      const r = size * 0.19;
      ctx.beginPath();
      ctx.arc(size - r - size * 0.04, size - r - size * 0.04, r, 0, 2 * Math.PI);
      ctx.fillStyle = '#ffe14d';
      ctx.fill();
      ctx.lineWidth = Math.max(1, size * 0.06);
      ctx.strokeStyle = '#191c2e';
      ctx.stroke();
      return [size, ctx.getImageData(0, 0, size, size)];
    })
  ).then(Object.fromEntries);
  onIcons.catch(() => (onIcons = null)); // try again next time
  return onIcons;
}

function showActive(tabId, on) {
  (on ? iconsWithDot().then((imageData) => chrome.action.setIcon({ tabId, imageData })) : chrome.action.setIcon({ tabId, path: ICON_PATHS }))
    .catch(() => {});
  chrome.action
    .setTitle({ tabId, title: on ? 'Scrollingo is on for this page. Click to turn it off.' : 'Turn Scrollingo on for this page' })
    .catch(() => {});
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'scrollingo-import' && tab?.id) importPage(tab).catch((err) => console.warn('[scrollingo]', err.message));
  if (info.menuItemId === 'scrollingo-review') openApp('review');
  if (info.menuItemId === 'scrollingo-library') openApp('library');
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'change') {
    Promise.resolve()
      .then(() => CHANGES[msg.op](msg))
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ error: err.message }));
    return true; // async response
  }
  if (msg.action === 'translate') {
    translate(msg.text, msg.targetLang, msg.sourceLang || 'auto')
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message || 'Translation failed' }));
    return true; // async response
  }
  if (msg.action === 'importPage') {
    importPage(sender.tab)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.action === 'speak') {
    azureSpeak(msg.text, msg.lang, msg.voice)
      .then((audio) => sendResponse({ audio }))
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.action === 'voices') {
    azureVoices(msg.lang)
      .then((voices) => sendResponse({ voices }))
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.action === 'activeChanged' && sender.tab?.id) showActive(sender.tab.id, !!msg.active);
  if (msg.action === 'openApp') openApp(msg.view);
  if (msg.action === 'openSettings') chrome.runtime.openOptionsPage();
});

/** Open the library, review or words page, reusing its tab if there is one. */
async function openApp(view) {
  const url = SCROLLINGO.pageUrl(view);
  const home = chrome.runtime.getURL('app.html');
  const existing = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(home));
  if (existing?.id) {
    await chrome.tabs.update(existing.id, { active: true, url });
    if (existing.windowId != null) await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}

// ── Saved words and library ──────────────────────────────────────────────────
// Each change reads a whole list and writes it back, so they run one at a time.

let lastChange = Promise.resolve();

function changeList(name, edit) {
  const run = lastChange.then(async () => {
    const { [name]: list = [] } = await chrome.storage.local.get(name);
    await chrome.storage.local.set({ [name]: edit(list) });
  });
  lastChange = run.catch(() => {}); // a failed change mustn't block the next one
  return run;
}

const editWord = (key, edit) =>
  changeList('savedWords', (list) => list.map((w) => (SCROLLINGO.wordKey(w) === key ? { ...w, ...edit(w) } : w)));

const CHANGES = {
  saveWord: ({ entry }) =>
    changeList('savedWords', (list) =>
      list.some((w) => SCROLLINGO.wordKey(w) === SCROLLINGO.wordKey(entry)) ? list : [...list, entry]),
  updateWord: ({ key, changes }) => editWord(key, () => changes),
  gradeWord: ({ key, grade }) => editWord(key, (w) => SCROLLINGO.schedule(w, grade)),
  removeWord: ({ key }) => changeList('savedWords', (list) => list.filter((w) => SCROLLINGO.wordKey(w) !== key)),
  saveDoc: ({ doc }) => changeList('library', (list) => [doc, ...list]),
  removeDoc: ({ id }) => changeList('library', (list) => list.filter((d) => d.id !== id)),
};

// ── Translation ──────────────────────────────────────────────────────────────

// A service that hangs counts as failed, so the next one gets its turn.
const TRANSLATE_TIMEOUT = 6000;
const AZURE_TIMEOUT = 10000;

async function translate(text, targetLang, sourceLang) {
  const errors = [];
  for (const provider of [google, myMemory]) {
    try {
      return await provider(text, targetLang, sourceLang);
    } catch (err) {
      errors.push(err.message);
    }
  }
  console.warn('[scrollingo] translation failed:', errors);
  throw new Error('The translation service didn’t respond. Try again in a moment.');
}

async function google(text, targetLang, sourceLang) {
  const params = new URLSearchParams({ client: 'gtx', sl: sourceLang, tl: targetLang, q: text });
  const res = await fetch(`https://translate.googleapis.com/translate_a/single?${params}&dt=t&dt=bd`, {
    signal: AbortSignal.timeout(TRANSLATE_TIMEOUT),
  });
  if (!res.ok) throw new Error(`google: HTTP ${res.status}`);
  const data = await res.json();
  const translation = (data?.[0] || []).map((s) => (typeof s?.[0] === 'string' ? s[0] : '')).join('').trim();
  if (!translation) throw new Error('google: empty response');
  const alternatives = [];
  for (const entry of Array.isArray(data?.[1]) ? data[1] : []) {
    for (const term of Array.isArray(entry?.[1]) ? entry[1] : []) {
      if (typeof term === 'string' && term !== translation && !alternatives.includes(term)) alternatives.push(term);
    }
  }
  return {
    translation,
    alternatives: alternatives.slice(0, 4),
    sourceLang: String(data?.[2] || sourceLang).split('-')[0],
    targetLang,
  };
}

async function myMemory(text, targetLang, sourceLang) {
  const pair = `${sourceLang === 'auto' ? 'Autodetect' : sourceLang}|${targetLang}`;
  const params = new URLSearchParams({ q: text, langpair: pair });
  const res = await fetch(`https://api.mymemory.translated.net/get?${params}`, { signal: AbortSignal.timeout(TRANSLATE_TIMEOUT) });
  if (!res.ok) throw new Error(`mymemory: HTTP ${res.status}`);
  const data = await res.json();
  if (Number(data.responseStatus) !== 200) throw new Error(`mymemory: ${data.responseDetails || 'failed'}`);
  return {
    translation: data.responseData.translatedText,
    alternatives: [],
    sourceLang: String(data.responseData.detectedLanguage || sourceLang).split('-')[0],
    targetLang,
  };
}

// ── Speech (optional) ────────────────────────────────────────────────────────
// With an Azure Speech key in Settings, words are read by a neural voice.
// Without one, pages use the computer's built-in voices.

const AZURE_TTS = (region) => `https://${region}.tts.speech.microsoft.com/cognitiveservices`;
const spoken = new Map(); // "voice|text" → base64 mp3
let voiceList = null;

async function azureConfig() {
  const { azureKey, azureRegion } = await chrome.storage.local.get(['azureKey', 'azureRegion']);
  if (!azureKey || !azureRegion) throw new Error('Azure Speech isn’t set up.');
  return { key: azureKey, region: azureRegion };
}

/** Azure's voices for a language, the usual accent first. */
async function azureVoices(lang) {
  const { key, region } = await azureConfig();
  const id = `${region}:${key}`;
  if (voiceList?.id !== id) {
    let res;
    try {
      res = await fetch(`${AZURE_TTS(region)}/voices/list`, {
        headers: { 'Ocp-Apim-Subscription-Key': key },
        signal: AbortSignal.timeout(AZURE_TIMEOUT),
      });
    } catch {
      throw new Error('Couldn’t reach Azure. Check the region.');
    }
    if (!res.ok) throw new Error(res.status === 401 ? 'Azure didn’t accept that key for that region.' : `Azure: HTTP ${res.status}`);
    voiceList = { id, voices: await res.json() };
  }
  const tag = SCROLLINGO.ttsTag(lang).toLowerCase();
  return voiceList.voices
    .filter((v) => v.Locale.toLowerCase().split('-')[0] === tag.split('-')[0])
    .sort((a, b) => (b.Locale.toLowerCase() === tag) - (a.Locale.toLowerCase() === tag))
    .map((v) => ({ name: v.ShortName, label: `${v.DisplayName} · ${v.LocaleName} · ${v.Gender}` }));
}

const xml = (s) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function azureSpeak(text, lang, voice) {
  const { key, region } = await azureConfig();
  const base = SCROLLINGO.ttsTag(lang).split('-')[0];
  const { azureVoices: chosen = {} } = await chrome.storage.local.get('azureVoices');
  voice ||= chosen[base] || (await azureVoices(lang))[0]?.name;
  if (!voice) throw new Error('Azure has no voice for this language.');
  const id = `${voice}|${text}`;
  if (spoken.has(id)) return spoken.get(id);

  const locale = voice.split('-').slice(0, 2).join('-');
  const res = await fetch(`${AZURE_TTS(region)}/v1`, {
    method: 'POST',
    signal: AbortSignal.timeout(AZURE_TIMEOUT),
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
    },
    body: `<speak version="1.0" xml:lang="${xml(locale)}"><voice name="${xml(voice)}"><prosody rate="-8%">${xml(text)}</prosody></voice></speak>`,
  });
  if (!res.ok) throw new Error(`Azure: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const audio = btoa(binary);
  if (spoken.size >= 300) spoken.delete(spoken.keys().next().value);
  spoken.set(id, audio);
  return audio;
}

// ── Reading mode ─────────────────────────────────────────────────────────────

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'ping' });
  } catch {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['palette.css', 'content.css'] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['shared.js', 'content.js'] });
  }
}

/**
 * Pull the article text out of a tab and open it in Scrollingo's own reader
 * (reader.html). It's kept in the library; opening it again updates that entry.
 */
async function importPage(tab) {
  if (!tab?.id || !/^https?:/.test(tab.url || '')) throw new Error('This kind of page can’t be opened in the reader.');
  try {
    await ensureContentScript(tab.id);
  } catch {
    throw new Error('Chrome doesn’t let extensions read this page.');
  }
  let doc;
  try {
    doc = await chrome.tabs.sendMessage(tab.id, { action: 'extract' });
  } catch {
    throw new Error('Reload this page, then try again.');
  }
  if (!doc?.content || doc.content.length < 80) throw new Error('No article text found on this page.');

  let id;
  await changeList('library', (list) => {
    id = list.find((d) => d.url === doc.url)?.id || `d-${Date.now().toString(36)}`;
    return [{ ...doc, id, importedAt: Date.now() }, ...list.filter((d) => d.id !== id)];
  });
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`reader.html?id=${id}`),
    index: tab.index + 1,
    openerTabId: tab.id,
  });
  return { ok: true };
}

