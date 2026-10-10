const S = globalThis.SCROLLINGO;
const $ = (id) => document.getElementById(id);

const langSelect = $('target-lang');
for (const [code, name] of S.LANGUAGES) langSelect.add(new Option(name, code));

function renderStatus(alwaysOn) {
  $('status').classList.toggle('on', alwaysOn);
  $('status-title').textContent = alwaysOn ? 'On for every page' : 'On for one page at a time';
  $('status-sub').textContent = alwaysOn
    ? 'Words are clickable on every page you open.'
    : 'Click the Scrollingo icon to turn it on for the page you’re on. It turns off when you leave.';
  $('toggle').textContent = alwaysOn ? 'Turn off everywhere' : 'Turn on everywhere';
}

async function render() {
  const cfg = await chrome.storage.local.get(['alwaysOn', 'targetLang', 'autoSpeak', 'autoSave', 'savedWords', 'appUrl']);
  renderStatus(!!cfg.alwaysOn);
  langSelect.value = cfg.targetLang || 'en';
  $('auto-speak').checked = !!cfg.autoSpeak;
  $('auto-save').checked = cfg.autoSave !== false;
  if (document.activeElement !== $('app-url')) $('app-url').value = cfg.appUrl || S.DEFAULT_APP_URL;
  const words = cfg.savedWords || [];
  $('vocab-count').textContent = words.length;
  $('due-count').textContent = words.filter((w) => S.isDue(w)).length;
}

$('toggle').addEventListener('click', async () => {
  const { alwaysOn } = await chrome.storage.local.get('alwaysOn');
  chrome.storage.local.set({ alwaysOn: !alwaysOn });
});
langSelect.addEventListener('change', () => chrome.storage.local.set({ targetLang: langSelect.value }));
$('auto-speak').addEventListener('change', (e) => chrome.storage.local.set({ autoSpeak: e.target.checked }));
$('auto-save').addEventListener('change', (e) => chrome.storage.local.set({ autoSave: e.target.checked }));
$('app-url').addEventListener('change', (e) => {
  try {
    chrome.storage.local.set({ appUrl: new URL(e.target.value).origin });
  } catch {
    e.target.value = S.DEFAULT_APP_URL;
  }
});
$('open-review').addEventListener('click', () => chrome.runtime.sendMessage({ action: 'openApp', path: '/flashcards' }));
$('open-vocab').addEventListener('click', () => chrome.runtime.sendMessage({ action: 'openApp', path: '/vocabulary' }));

chrome.storage.onChanged.addListener(render);
render();
