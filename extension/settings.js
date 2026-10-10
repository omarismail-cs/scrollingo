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
voiceLang.value = 'es';

async function renderVoices() {
  const { voices = {} } = await chrome.storage.local.get('voices');
  const list = S.voicesFor(speechSynthesis.getVoices(), voiceLang.value);
  voiceSelect.replaceChildren(...list.map((v) => new Option(v.name, v.name)));
  voiceSelect.disabled = $('voice-test').disabled = !list.length;
  if (list.length) voiceSelect.value = S.pickVoice(list, voiceLang.value, voices[voiceLang.value]).name;
  else voiceSelect.add(new Option('No voice installed'));
  $('voice-hint').textContent = list.length
    ? 'Pick the one that sounds best for each language you read.'
    : `Your computer has no ${S.languageName(voiceLang.value)} voice. Add one in your system’s speech settings.`;
}

function testVoice() {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(SAMPLES[voiceLang.value]);
  u.lang = S.ttsTag(voiceLang.value);
  u.rate = 0.92;
  u.voice = speechSynthesis.getVoices().find((v) => v.name === voiceSelect.value) || null;
  speechSynthesis.speak(u);
}

voiceLang.addEventListener('change', renderVoices);
voiceSelect.addEventListener('change', async () => {
  const { voices = {} } = await chrome.storage.local.get('voices');
  await chrome.storage.local.set({ voices: { ...voices, [voiceLang.value]: voiceSelect.value } });
  testVoice();
});
$('voice-test').addEventListener('click', testVoice);
speechSynthesis.addEventListener('voiceschanged', renderVoices);
renderVoices();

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
