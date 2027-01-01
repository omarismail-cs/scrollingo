import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';

const source = (name) => readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');

/** The real service worker, with chrome.* replaced by an in-memory version. */
function start(data = {}) {
  const on = {};
  const event = (name) => ({ addListener: (fn) => (on[name] = fn) });
  const opened = [];
  const state = { data, failNextWrite: false, page: null, opened };
  const chrome = {
    runtime: { onInstalled: event('installed'), onMessage: event('message'), getURL: (p) => `ext://${p}` },
    action: { onClicked: event('clicked'), setBadgeText: async () => {}, setTitle: async () => {} },
    contextMenus: { onClicked: event('menu'), removeAll: async () => {}, create() {} },
    tabs: {
      onUpdated: event('updated'),
      sendMessage: async (_id, msg) => (msg.action === 'extract' ? state.page : { ok: true }),
      create: async (tab) => opened.push(tab.url),
      query: async () => [],
    },
    storage: {
      local: {
        async get(keys) {
          await tick();
          return structuredClone(Object.fromEntries([keys].flat().filter((k) => k in state.data).map((k) => [k, state.data[k]])));
        },
        async set(values) {
          await tick();
          if (state.failNextWrite) {
            state.failNextWrite = false;
            throw new Error('disk full');
          }
          Object.assign(state.data, structuredClone(values));
        },
        async remove(keys) {
          for (const k of [keys].flat()) delete state.data[k];
        },
      },
    },
  };
  const global = {};
  new Function('globalThis', 'chrome', source('shared.js'))(global, chrome);
  new Function('importScripts', 'SCROLLINGO', 'chrome', 'fetch', source('background.js'))(
    () => {}, global.SCROLLINGO, chrome, (...args) => state.fetch(...args));
  state.on = on;
  state.send = (msg, sender = {}) => new Promise((resolve, reject) => {
    // Chrome drops a late answer unless the listener returned true.
    if (on.message(msg, sender, resolve) !== true) reject(new Error('the listener must return true'));
  });
  state.change = (op, rest) => state.send({ action: 'change', op, ...rest });
  return state;
}

const word = (name, more = {}) => ({
  word: name, translation: `${name}-en`, sourceLanguage: 'es', easeFactor: 2.5, interval: 0, reviewCount: 0, nextReview: 1, ...more,
});

test('changes made at the same time are all kept', async () => {
  const app = start({ savedWords: [word('uno'), word('dos'), word('tres')] });
  await Promise.all([
    app.change('saveWord', { entry: word('cuatro') }),
    app.change('saveWord', { entry: word('cinco') }),
    app.change('removeWord', { key: 'es:uno' }),
    app.change('updateWord', { key: 'es:dos', changes: { translation: 'two' } }),
    app.change('gradeWord', { key: 'es:dos', grade: 'good' }),
  ]);
  const words = app.data.savedWords;
  assert.deepEqual(words.map((w) => w.word), ['dos', 'tres', 'cuatro', 'cinco']);
  assert.equal(words[0].translation, 'two');
  assert.equal(words[0].reviewCount, 1);
  assert.equal(words[0].interval, 1);
});

test('saving a word twice keeps the first one and its progress', async () => {
  const app = start({ savedWords: [word('uno', { reviewCount: 4 })] });
  await app.change('saveWord', { entry: word('Uno') });
  assert.equal(app.data.savedWords.length, 1);
  assert.equal(app.data.savedWords[0].reviewCount, 4);
});

test('a failed write is reported and does not block later changes', async () => {
  const app = start();
  app.failNextWrite = true;
  const [first, second] = await Promise.all([
    app.change('saveWord', { entry: word('uno') }),
    app.change('saveWord', { entry: word('dos') }),
  ]);
  assert.equal(first.error, 'disk full');
  assert.equal(second.ok, true);
  assert.deepEqual(app.data.savedWords.map((w) => w.word), ['dos']);
});

test('the backup service is used when Google fails or hangs', async () => {
  const app = start();
  const signals = [];
  app.fetch = async (url, { signal }) => {
    signals.push(signal);
    if (url.includes('googleapis')) throw new DOMException('timed out', 'TimeoutError');
    return Response.json({ responseStatus: 200, responseData: { translatedText: 'dog' } });
  };
  const res = await app.send({ action: 'translate', text: 'perro', targetLang: 'en', sourceLang: 'es' });
  assert.equal(res.translation, 'dog');
  assert.equal(signals.length, 2);
  assert.ok(signals.every((s) => s instanceof AbortSignal));
});

test('a page kept by the oldest versions moves into the library once', async () => {
  const app = start({ library: [{ id: 'd-1', url: 'https://a.example/' }], readerDoc: { title: 'Old', url: 'https://old.example/', content: 'text' } });
  await app.on.installed();
  await app.on.installed();
  assert.deepEqual(app.data.library.map((d) => d.url), ['https://a.example/', 'https://old.example/']);
  assert.equal('readerDoc' in app.data, false);
});

test('an old reader page without an address is kept too', async () => {
  const app = start({ library: [{ id: 'd-1', url: null }], readerDoc: { title: 'Old', url: null, content: 'text' } });
  await app.on.installed();
  assert.deepEqual(app.data.library.map((d) => d.id), ['d-1', 'd-old']);
});

test('texts can be added to and removed from the library', async () => {
  const app = start({ library: [{ id: 'd-1' }] });
  await app.change('saveDoc', { doc: { id: 'd-2' } });
  assert.deepEqual(app.data.library.map((d) => d.id), ['d-2', 'd-1']);
  await app.change('removeDoc', { id: 'd-1' });
  assert.deepEqual(app.data.library.map((d) => d.id), ['d-2']);
});

test('an unknown change is reported as an error', async () => {
  assert.ok((await start().change('nope')).error);
});

test('reading a page again updates its library entry', async () => {
  const app = start({ library: [{ id: 'd-other', url: 'https://b.example/' }, { id: 'd-old', url: 'https://a.example/', content: 'old' }] });
  app.page = { title: 'A', url: 'https://a.example/', content: 'x'.repeat(100) };
  const res = await app.send({ action: 'importPage' }, { tab: { id: 1, index: 0, url: 'https://a.example/' } });
  assert.deepEqual(res, { ok: true });
  assert.deepEqual(app.data.library.map((d) => d.id), ['d-old', 'd-other']);
  assert.equal(app.data.library[0].content.length, 100);
  assert.deepEqual(app.opened, ['ext://reader.html?id=d-old']);
});

test('updating the extension keeps words and library, and drops web app leftovers', async () => {
  const savedWords = [word('uno')];
  const library = [{ id: 'd-1' }];
  const app = start({ savedWords, library, appUrl: 'http://localhost:3000', pendingImports: [{ id: 'd-1' }], targetLang: 'ar' });
  await app.on.installed();
  assert.deepEqual(app.data, { savedWords, library, targetLang: 'ar', alwaysOn: false, autoSpeak: false, autoSave: true });
});
