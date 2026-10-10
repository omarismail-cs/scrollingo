importScripts('shared.js');

// Click the toolbar icon (or Alt+S) to turn Scrollingo on for the page in that
// tab only. Other tabs stay off, and leaving the page turns it off again, unless
// "Turn on everywhere" is switched on in Settings (alwaysOn).

chrome.runtime.onInstalled.addListener(async () => {
  const cfg = await chrome.storage.local.get(['alwaysOn', 'targetLang', 'autoSpeak', 'autoSave', 'appUrl']);
  const defaults = {};
  if (cfg.alwaysOn === undefined) defaults.alwaysOn = false;
  if (!cfg.targetLang) defaults.targetLang = 'en';
  if (cfg.autoSpeak === undefined) defaults.autoSpeak = false;
  if (cfg.autoSave === undefined) defaults.autoSave = true;
  if (!cfg.appUrl) defaults.appUrl = SCROLLINGO.DEFAULT_APP_URL;
  if (Object.keys(defaults).length) await chrome.storage.local.set(defaults);
  // Settings from older versions that no longer exist.
  await chrome.storage.local.remove(['autoActivate', 'enabled']);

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
  onIcons ??= Promise.all(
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
  if (info.menuItemId === 'scrollingo-review') openApp('/flashcards');
  if (info.menuItemId === 'scrollingo-library') openApp('/');
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'translate') {
    translate(msg.text, msg.targetLang, msg.sourceLang || 'auto')
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message || 'Translation failed' }));
    return true; // async response
  }
  if (msg.action === 'importPage') {
    importPage(msg.tab || sender.tab)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
  if (msg.action === 'activeChanged' && sender.tab?.id) showActive(sender.tab.id, !!msg.active);
  if (msg.action === 'openApp') openApp(msg.path || '/');
  if (msg.action === 'openSettings') chrome.runtime.openOptionsPage();
});

// Library, review and words are pages inside the extension, so nothing has to
// be running on localhost. The web app's paths map onto them.
const VIEWS = { '/flashcards': 'review', '/vocabulary': 'words', '/reader': 'library', '/': 'library' };

async function openApp(path) {
  const url = SCROLLINGO.pageUrl(VIEWS[path] || path.replace(/^\//, '') || 'library');
  const home = chrome.runtime.getURL('app.html');
  const existing = (await chrome.tabs.query({})).find((t) => t.url?.startsWith(home));
  if (existing?.id) {
    await chrome.tabs.update(existing.id, { active: true, url });
    if (existing.windowId != null) await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}

// ── Translation ──────────────────────────────────────────────────────────────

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
  const res = await fetch(`https://translate.googleapis.com/translate_a/single?${params}&dt=t&dt=bd`);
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
  const res = await fetch(`https://api.mymemory.translated.net/get?${params}`);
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

// ── Reading mode ─────────────────────────────────────────────────────────────

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'ping' });
  } catch {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ['content.css'] });
    await chrome.scripting.executeScript({ target: { tabId }, files: ['shared.js', 'content.js'] });
  }
}

/**
 * Pull the article text out of a tab and open it in Scrollingo's own reader
 * (reader.html, part of the extension, so it works even when the web app isn't
 * running). The page is also queued for the web app's library, which picks it
 * up the next time it's open.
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

  const { library = [], pendingImports = [] } = await chrome.storage.local.get(['library', 'pendingImports']);
  const old = library.find((d) => d.url === doc.url);
  const entry = { ...doc, id: old?.id || `d-${Date.now().toString(36)}`, importedAt: Date.now() };
  await chrome.storage.local.set({
    library: [entry, ...library.filter((d) => d.id !== entry.id)],
    // Also offered to the optional web app the next time it's open.
    pendingImports: [...pendingImports.filter((d) => d.url !== entry.url), entry].slice(-20),
  });
  await chrome.tabs.create({
    url: chrome.runtime.getURL(`reader.html?id=${entry.id}`),
    index: tab.index + 1,
    openerTabId: tab.id,
  });
  return { ok: true };
}

