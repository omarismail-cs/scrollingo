// Renders the article saved by "Read this page in Scrollingo". content.js (loaded
// after this) makes every word clickable, exactly like on a normal page.
// Tells content.js this page is always on (set before it loads).
window.SCROLLINGO_READER = true;

(async () => {
  const article = document.getElementById('article');
  const id = new URLSearchParams(location.search).get('id');
  const { library = [], readerDoc, readerSize } = await chrome.storage.local.get(['library', 'readerDoc', 'readerSize']);
  // readerDoc: where older versions kept the last imported page.
  const doc = library.find((d) => d.id === id) || (!id && (library[0] || readerDoc));

  if (!doc) {
    article.className = 'empty';
    article.append(
      Object.assign(document.createElement('h1'), { textContent: id ? 'This text was removed' : 'Nothing to read yet' }),
      Object.assign(document.createElement('p'), {
        textContent: 'On any article, click the Scrollingo icon, then “Read this page in Scrollingo” in the pill. Your library has everything you’ve opened.',
      })
    );
    document.querySelector('.bar .size').hidden = true;
    return;
  }

  document.title = `${doc.title} · Scrollingo`;
  if (doc.language) document.documentElement.lang = doc.language;
  const meta = Object.assign(document.createElement('p'), { className: 'meta' });
  try {
    const link = Object.assign(document.createElement('a'), {
      href: doc.url,
      target: '_blank',
      rel: 'noreferrer',
      textContent: `From ${new URL(doc.url).hostname.replace(/^www\./, '')}`,
    });
    meta.append(link);
  } catch {
    meta.textContent = 'Pasted text';
  }
  const title = Object.assign(document.createElement('h1'), { textContent: doc.title, dir: 'auto' });
  const hint = Object.assign(document.createElement('p'), {
    className: 'hint',
    textContent: 'Click a word to translate it, or drag across a phrase. Every word you look up is saved for review.',
  });
  const text = document.createElement('div');
  text.className = 'text';
  text.dir = 'auto';
  for (const block of doc.content.split(/\n{2,}/)) {
    const p = document.createElement('p');
    p.textContent = block;
    p.dir = 'auto';
    text.append(p);
  }
  article.append(meta, title, hint, text);

  let size = readerSize || 1.25;
  const applySize = () => text.style.setProperty('--size', `${size}rem`);
  applySize();
  const resize = (delta) => {
    size = Math.min(2, Math.max(1, Math.round((size + delta) * 100) / 100));
    applySize();
    chrome.storage.local.set({ readerSize: size });
  };
  document.getElementById('smaller').addEventListener('click', () => resize(-0.1));
  document.getElementById('bigger').addEventListener('click', () => resize(0.1));
})();
