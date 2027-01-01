// The extension's own home: your library of texts, flashcard review and word
// list, all stored in chrome.storage.local.
const S = globalThis.SCROLLINGO;
const main = document.getElementById('main');
const DAY = 24 * 60 * 60 * 1000;

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') node.className = v;
    else if (k in node && k !== 'list') node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

const getWords = async () => (await chrome.storage.local.get('savedWords')).savedWords || [];
const getLibrary = async () => (await chrome.storage.local.get('library')).library || [];

/** Change the saved words or library; says so and returns false if it didn't work. */
async function change(op, data) {
  try {
    await S.change(op, data);
    return true;
  } catch (err) {
    console.warn('[scrollingo]', err.message);
    alert('Scrollingo couldn’t save that change. Try again.');
    return false;
  }
}

function inDays(ms) {
  const days = Math.round((ms - Date.now()) / DAY);
  if (ms <= Date.now()) return 'Due now';
  if (days < 1) return 'Later today';
  if (days === 1) return 'Tomorrow';
  if (days < 30) return `In ${days} days`;
  return `In ${Math.round(days / 30)} month${days < 45 ? '' : 's'}`;
}

const intervalLabel = (days) => (days < 1 ? 'again soon' : days === 1 ? '1 day' : days < 30 ? `${days} days` : `${Math.round(days / 30)} mo`);

/** The sentence with the word marked (or blanked out). */
function contextWith(context, word, blank) {
  const at = S.locate(context, word);
  if (!at) return null;
  const end = at.index + at.length;
  return [
    context.slice(0, at.index),
    blank ? h('span', { class: 'gap', 'aria-label': 'missing word' }, '\u00a0') : h('mark', {}, context.slice(at.index, end)),
    context.slice(end),
  ];
}

// ── Library ──────────────────────────────────────────────────────────────────

async function renderLibrary() {
  const docs = await getLibrary();
  let form = null;

  const addButton = h('button', { class: 'btn dark', onclick: () => toggleForm() }, 'Paste a text');
  const list = docs.length
    ? h('ul', { class: 'docs' }, docs.map(docRow))
    : h('div', { class: 'empty' },
        h('strong', {}, 'Nothing here yet'),
        'On any article, click the Scrollingo icon, then “Read this page in Scrollingo” in the pill. Or paste a text you want to read.');

  // Someone is pasting a text: update the list and leave the form alone.
  if (main.querySelector('form.add')) return main.querySelector('.docs, .empty').replaceWith(list);

  function toggleForm() {
    if (form) {
      form.remove();
      form = null;
      return;
    }
    const title = h('input', { class: 'field', placeholder: 'Title (optional)', 'aria-label': 'Title' });
    const lang = h('select', { class: 'field', 'aria-label': 'Language of the text' },
      h('option', { value: 'auto' }, 'Detect language'),
      S.LANGUAGES.map(([code, name]) => h('option', { value: code }, name)));
    const body = h('textarea', { class: 'field', placeholder: 'Paste the text you want to read', 'aria-label': 'Text', dir: 'auto' });
    form = h('form', { class: 'add', onsubmit: async (e) => {
      e.preventDefault();
      const content = body.value.trim();
      if (!content) return body.focus();
      const doc = {
        id: `d-${Date.now().toString(36)}`,
        title: title.value.trim() || content.split(/\s+/).slice(0, 8).join(' '),
        content,
        language: lang.value === 'auto' ? null : lang.value,
        url: null,
        importedAt: Date.now(),
      };
      if (await change('saveDoc', { doc })) location.href = `reader.html?id=${doc.id}`;
    } },
      h('div', { class: 'row' }, title, lang),
      body,
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn plain', onclick: () => toggleForm() }, 'Cancel'),
        h('button', { type: 'submit', class: 'btn dark' }, 'Save and read')));
    head.after(form);
    body.focus();
  }

  const head = h('div', { class: 'head' },
    h('div', {}, h('h1', {}, 'Library'), h('p', { class: 'lead' }, 'Articles you opened in Scrollingo’s reader and texts you pasted.')),
    addButton);
  main.replaceChildren(head, list);
}

function docRow(doc) {
  let where = 'Pasted text';
  try {
    if (doc.url) where = new URL(doc.url).hostname.replace(/^www\./, '');
  } catch {}
  const bits = [where, doc.language && S.languageName(doc.language), new Date(doc.importedAt || Date.now()).toLocaleDateString()];
  return h('li', {},
    h('a', { href: `reader.html?id=${doc.id}` }, h('strong', { dir: 'auto' }, doc.title), h('small', {}, bits.filter(Boolean).join(', '))),
    h('button', { class: 'del', onclick: async () => {
      if (!confirm(`Remove “${doc.title}” from your library? Words you saved from it stay in your list.`)) return;
      await change('removeDoc', { id: doc.id });
    } }, 'Remove'));
}

// ── Review ───────────────────────────────────────────────────────────────────

let session = null; // { queue: [wordKey], done, revealed, grading }

async function renderReview() {
  const words = await getWords();
  const { reviewMode = 'gap' } = await chrome.storage.local.get('reviewMode');
  const byKey = new Map(words.map((w) => [S.wordKey(w), w]));

  if (!session) session = { queue: words.filter((w) => S.isDue(w)).map(S.wordKey), done: 0, revealed: false };
  session.queue = session.queue.filter((k) => byKey.has(k));
  // Words saved or due since the session started join the end. Not while a grade
  // is being stored: that word still looks due.
  if (!session.grading) {
    const queued = new Set(session.queue);
    session.queue.push(...words.filter((w) => S.isDue(w)).map(S.wordKey).filter((k) => !queued.has(k)));
  }

  const modes = h('div', { class: 'modes', role: 'group', 'aria-label': 'Card style' },
    [['gap', 'Fill the gap'], ['word', 'Show the word']].map(([mode, label]) =>
      h('button', { 'aria-pressed': String(reviewMode === mode), onclick: () => chrome.storage.local.set({ reviewMode: mode }) }, label)));
  const head = h('div', { class: 'head' },
    h('div', {}, h('h1', {}, 'Review'), h('p', { class: 'lead' }, 'Words you looked up, in the sentence you found them in.')),
    modes);

  if (!words.length) {
    return main.replaceChildren(head, h('div', { class: 'empty' }, h('strong', {}, 'No words yet'),
      'Turn Scrollingo on for a page and click words you don’t know. Each one becomes a card here.'));
  }
  const card = byKey.get(session.queue[0]);
  if (!card) {
    const next = Math.min(...words.map((w) => w.nextReview || 0));
    return main.replaceChildren(head, h('div', { class: 'empty' },
      h('strong', {}, session.done ? `Done: ${session.done} card${session.done === 1 ? '' : 's'} reviewed` : 'Nothing to review right now'),
      `Your next card is due ${inDays(next).toLowerCase()}.`));
  }

  const gap = reviewMode === 'gap' && card.context ? contextWith(card.context, card.word, true) : null;
  const prompt = gap
    ? h('div', {}, h('p', { class: 'prompt', dir: 'auto' }, gap), h('p', { class: 'clue' }, `Means “${card.translation}”`))
    : h('div', {}, h('p', { class: 'prompt word', dir: 'auto' }, card.word),
        card.context && h('p', { class: 'ctx', dir: 'auto' }, contextWith(card.context, card.word, false) || card.context));

  const answer = session.revealed &&
    h('div', { class: 'answer' },
      h('div', { class: 'w', dir: 'auto' }, card.word), h('div', { class: 't', dir: 'auto' }, card.translation),
      gap && h('p', { class: 'ctx', dir: 'auto' }, contextWith(card.context, card.word, false)));

  const grades = ['again', 'hard', 'good', 'easy'];
  const controls = session.revealed
    ? h('div', { class: 'controls' }, grades.map((g) =>
        h('button', { class: `grade ${g}`, onclick: () => grade(card, g) },
          g[0].toUpperCase() + g.slice(1), h('small', {}, intervalLabel(S.schedule(card, g).interval)))))
    : h('div', { class: 'controls' }, h('button', { class: 'btn dark', onclick: reveal }, 'Show answer'));

  main.replaceChildren(head,
    h('section', { class: 'card' },
      h('div', { class: 'progress' }, `${session.done + 1} of ${session.done + session.queue.length}`),
      prompt, answer, controls),
    h('p', { class: 'keys' }, session.revealed
      ? ['Keys: ', h('kbd', {}, '1'), ' again, ', h('kbd', {}, '2'), ' hard, ', h('kbd', {}, '3'), ' good, ', h('kbd', {}, '4'), ' easy']
      : ['Press ', h('kbd', {}, 'Space'), ' to show the answer']));
}

function reveal() {
  session.revealed = true;
  renderReview();
}

async function grade(card, g) {
  if (session.grading) return; // a double click mustn't grade the card twice
  const key = S.wordKey(card);
  const current = session;
  const before = { ...session, queue: [...session.queue] };
  // Move on first: the page redraws as soon as the change is stored.
  session.grading = true;
  session.queue.shift();
  if (g === 'again') session.queue.push(key); // see it again this session
  else session.done += 1;
  session.revealed = false;
  if (!(await change('gradeWord', { key, grade: g }))) Object.assign(current, before);
  current.grading = false;
  if (view() === 'review') render();
}

document.addEventListener('keydown', (e) => {
  if (view() !== 'review' || !session?.queue.length || session.grading || e.target.closest('input, textarea, select')) return;
  if (!session.revealed && (e.key === ' ' || e.key === 'Enter')) {
    e.preventDefault();
    reveal();
  } else if (session.revealed && ['1', '2', '3', '4'].includes(e.key)) {
    main.querySelectorAll('.grade')[Number(e.key) - 1]?.click();
  }
});

// ── Words ────────────────────────────────────────────────────────────────────

let search = '';

/** The word list. The search box stays in place; only what's below it is redrawn. */
async function renderWords() {
  const words = (await getWords()).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  const q = search.trim().toLowerCase();
  const shown = q ? words.filter((w) => `${w.word} ${w.translation} ${w.context || ''}`.toLowerCase().includes(q)) : words;

  const results = h('div', { class: 'results' }, wordResults(words, shown));
  const lead = `${words.length} saved. Edit a translation by clicking it.`;

  const old = main.querySelector('.results');
  if (old) {
    main.querySelector('.lead').textContent = lead;
    main.querySelector('.export').disabled = !words.length;
    return old.replaceWith(results);
  }
  main.replaceChildren(
    h('div', { class: 'head' },
      h('div', {}, h('h1', {}, 'Your words'), h('p', { class: 'lead' }, lead)),
      h('div', { class: 'tools' },
        h('input', { class: 'field', type: 'search', placeholder: 'Search your words', value: search, 'aria-label': 'Search',
          oninput: (e) => {
            search = e.target.value;
            renderWords();
          } }),
        h('button', { class: 'btn plain export', onclick: async () => exportCsv(await getWords()), disabled: !words.length }, 'Export CSV'))),
    results);
}

function wordResults(words, shown) {
  if (!words.length) {
    return h('div', { class: 'empty' }, h('strong', {}, 'No words yet'),
      'Words you click on any page are saved here with the sentence they came from.');
  }
  if (!shown.length) return h('div', { class: 'empty' }, `No words match “${search}”.`);
  const now = Date.now();
  const rows = shown.map((w) => {
    const key = S.wordKey(w);
    return h('tr', {},
      h('td', { class: 'word', dir: 'auto' }, w.word, h('small', {}, S.languageName(w.sourceLanguage))),
      h('td', {}, h('input', { class: 'tr', value: w.translation, dir: 'auto', 'aria-label': `Translation of ${w.word}`,
        onchange: async (e) => {
          const translation = e.target.value.trim();
          if (translation && (await change('updateWord', { key, changes: { translation } }))) w.translation = translation;
          e.target.value = w.translation;
        } })),
      h('td', { class: 'ctx', dir: 'auto' }, w.context ? contextWith(w.context, w.word, false) || w.context : ''),
      h('td', { class: `when${S.isDue(w, now) ? ' due' : ''}` }, inDays(w.nextReview || 0)),
      h('td', {}, h('button', { class: 'del', title: `Delete ${w.word}`, 'aria-label': `Delete ${w.word}`,
        onclick: () => change('removeWord', { key }) }, '×')));
  });
  return h('table', {},
    h('thead', {}, h('tr', {}, ['Word', 'Translation', 'Where you found it', 'Next review', ''].map((t) => h('th', {}, t)))),
    h('tbody', {}, rows));
}

function exportCsv(words) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['word', 'translation', 'language', 'context', 'source'].join(',')];
  for (const w of words) lines.push([w.word, w.translation, w.sourceLanguage, w.context, w.sourceUrl].map(cell).join(','));
  const a = h('a', { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })), download: 'scrollingo-words.csv' });
  a.click();
  URL.revokeObjectURL(a.href);
}

// ── Routing ──────────────────────────────────────────────────────────────────

const VIEWS = { library: renderLibrary, review: renderReview, words: renderWords };
const view = () => (VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'library');

async function render() {
  const v = view();
  for (const a of document.querySelectorAll('nav a')) {
    if (a.dataset.view === v) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = { library: 'Library', review: 'Review', words: 'Your words' }[v] + ' · Scrollingo';
  const due = (await getWords()).filter((w) => S.isDue(w)).length;
  const badge = document.getElementById('due-badge');
  badge.hidden = !due;
  badge.textContent = due;
  await VIEWS[v]();
}

window.addEventListener('hashchange', () => {
  if (view() === 'review') session = null;
  render();
});
function refresh() {
  // Don't redraw the word list under someone typing a translation.
  if (view() === 'words' && document.activeElement?.classList.contains('tr')) return;
  render();
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.savedWords || changes.library || changes.reviewMode)) refresh();
});
// Cards come due while the tab is in the background.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
});
render();
