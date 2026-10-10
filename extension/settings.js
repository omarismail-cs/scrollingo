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
// ── Voice ────────────────────────────────────────────────────────────────────

const SAMPLES = {
  en: 'Good morning, how are you today?', es: 'Buenos días, ¿cómo estás hoy?', fr: 'Bonjour, comment allez-vous aujourd’hui ?',
  de: 'Guten Morgen, wie geht es dir heute?', it: 'Buongiorno, come stai oggi?', pt: 'Bom dia, como estás hoje?',
  ru: 'Доброе утро, как дела сегодня?', zh: '早上好，你今天好吗？', ja: 'おはようございます。今日はお元気ですか。',
  ko: '좋은 아침입니다. 오늘 어떠세요?', ar: 'صباح الخير، كيف حالك اليوم؟', nl: 'Goedemorgen, hoe gaat het vandaag?',
  pl: 'Dzień dobry, jak się dziś masz?', sv: 'God morgon, hur mår du idag?', tr: 'Günaydın, bugün nasılsın?',
};
const voiceLang = $('voice-lang');
const voiceSelect = $('voice');
for (const [code, name] of S.LANGUAGES) voiceLang.add(new Option(name, code));
voiceLang.value = 'ar';

// With an Azure key the list is Azure's voices; otherwise the computer's.
let usingAzure = false;

async function renderVoices() {
  const lang = voiceLang.value;
  const cfg = await chrome.storage.local.get(['voices', 'azureVoices', 'azureKey', 'azureRegion']);
  let list = [];
  let problem = '';
  usingAzure = !!(cfg.azureKey && cfg.azureRegion);
  if (usingAzure) {
    const res = await chrome.runtime.sendMessage({ action: 'voices', lang }).catch((err) => ({ error: err.message }));
    if (res?.voices) list = res.voices;
    else {
      usingAzure = false;
      problem = `${res?.error || 'Azure didn’t respond.'} Using your computer’s voices for now.`;
    }
  }
  if (!usingAzure) list = S.voicesFor(speechSynthesis.getVoices(), lang).map((v) => ({ name: v.name, label: v.name }));
  if (lang !== voiceLang.value) return; // changed while loading

  const chosen = (usingAzure ? cfg.azureVoices : cfg.voices)?.[lang];
  voiceSelect.replaceChildren(...list.map((v) => new Option(v.label, v.name)));
  voiceSelect.disabled = $('voice-test').disabled = !list.length;
  if (list.length) voiceSelect.value = list.some((v) => v.name === chosen) ? chosen : list[0].name;
  else voiceSelect.add(new Option('No voice installed'));
  $('voice-hint').textContent =
    problem ||
    (list.length
      ? 'Pick the one that sounds best for each language you read.'
      : `Your computer has no ${S.languageName(lang)} voice. Add a key below, or a voice in your system’s speech settings.`);
}

let testAudio = null;

async function testVoice() {
  speechSynthesis.cancel();
  testAudio?.pause();
  const lang = voiceLang.value;
  if (usingAzure) {
    const res = await chrome.runtime.sendMessage({ action: 'speak', text: SAMPLES[lang], lang, voice: voiceSelect.value });
    if (!res?.audio) return void ($('voice-hint').textContent = res?.error || 'Azure didn’t respond.');
    testAudio = new Audio(`data:audio/mpeg;base64,${res.audio}`);
    testAudio.play();
    return;
  }
  const u = new SpeechSynthesisUtterance(SAMPLES[lang]);
  u.lang = S.ttsTag(lang);
  u.rate = 0.92;
  u.voice = speechSynthesis.getVoices().find((v) => v.name === voiceSelect.value) || null;
  speechSynthesis.speak(u);
}

voiceLang.addEventListener('change', renderVoices);
voiceSelect.addEventListener('change', async () => {
  const store = usingAzure ? 'azureVoices' : 'voices';
  const { [store]: saved = {} } = await chrome.storage.local.get(store);
  await chrome.storage.local.set({ [store]: { ...saved, [voiceLang.value]: voiceSelect.value } });
  testVoice();
});
$('voice-test').addEventListener('click', testVoice);
speechSynthesis.addEventListener('voiceschanged', renderVoices);

for (const [id, key] of [['azure-key', 'azureKey'], ['azure-region', 'azureRegion']]) {
  $(id).addEventListener('change', async (e) => {
    // Regions are pasted as "UAE North" as often as "uaenorth".
    const value = key === 'azureRegion' ? e.target.value.toLowerCase().replace(/[^a-z0-9]/g, '') : e.target.value.trim();
    e.target.value = value;
    await chrome.storage.local.set({ [key]: value });
    renderVoices();
  });
}
chrome.storage.local.get(['azureKey', 'azureRegion']).then((cfg) => {
  $('azure-key').value = cfg.azureKey || '';
  $('azure-region').value = cfg.azureRegion || '';
  renderVoices();
});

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
