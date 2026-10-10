# Scrollingo

A Readlang-style language-learning app: read real texts in the language you're
learning, click any word (or drag across a phrase) to translate it, save the
words you don't know, and review them as spaced-repetition flashcards.

The **Chrome extension** (`extension/`) is the whole product on its own: click
to translate on any website, a distraction-free reader, your library, word list
and flashcard review all live inside it, so nothing needs to run on localhost.

There's also an optional **web app** (`app/`, Next.js) with the same reader,
word list and flashcards; words sync between the two while it's open.

## Install the extension

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension/` folder. After pulling new
   code, press the reload button on the extension's card and refresh open tabs.
3. Pin Scrollingo to the toolbar, then **click its icon** (or press
   <kbd>Alt</kbd>+<kbd>S</kbd>) to turn it on for the page you're on. Other tabs
   stay off, and it turns off when you go to another page. The icon shows an "on"
   badge on that tab and the page gets a small "Scrollingo is on" pill in the
   corner. To have it on for every page, use "Turn on everywhere" in Settings.

Click a word to translate it; drag across words for a phrase; Alt+click a link to
translate it instead of opening it. Every lookup is saved (undo with the
"✓ Saved" button), and the spot you looked it up is highlighted.

Drag the pill anywhere on the page. Drop it near a corner and it snaps there;
the position is remembered on every page.

Click the pill for **Read this page in Scrollingo** (also on the right-click
menu): the article text opens in Scrollingo's own reader tab, without menus or
ads, and words there translate and save the same way. It's kept in your
**Library** (the pill's "Library" link, or right-click the icon, then "My
library"), next to **Review** for flashcards and **Words** for everything you've
saved. Settings live on the extension's options page (right-click the icon, then
Options, or "Settings" in the pill).

**Syncing with the optional web app:** keep it running in the same browser.
Words saved with the extension are merged into the app, and edits or deletions in
the app flow back. If the app isn't at `http://localhost:3000`, change the
address in Settings.

## Run the web app (optional)

```bash
npm install
npm run dev        # http://localhost:3000
```

`npm run build && npm start` for a production build, `npm run lint` to lint.

### Features

- **Reader**: paste a text, import a web page by URL, or try a sample. Click a
  word to translate it, drag across words for a phrase. The spot you saved a
  word from is highlighted. Pick between dictionary alternatives before
  saving. Optional auto-speak (browser text-to-speech).
- **Vocabulary**: search, sort, edit translations inline, delete, export to CSV
  (importable into Anki).
- **Flashcards**: SM-2 spaced repetition with Again / Hard / Good / Easy
  (keys 1–4, space to reveal). "Fill the gap" mode shows the sentence you saved
  the word from with the word blanked out, like Readlang's context cards;
  "Word → meaning" is the classic front/back card. Cards you miss come back in
  the same session.

Everything is stored in the browser (localStorage); there are no accounts.

## How translation works

`app/api/translate` (and the extension's service worker) use Google Translate's
free public endpoint, with MyMemory as a fallback. Both are unofficial/free tiers
and rate-limit heavy use. For production, swap in a keyed API (Google Cloud
Translation, DeepL) in `app/api/translate/route.ts` and `extension/background.js`.

Single words are often mis-detected, so the reader detects a document's language
once from its opening text, and the extension uses the page's `<html lang>` (or
detects it from the first sentence you click in).

## Project layout

```
app/
  api/translate/   translation proxy (Google → MyMemory fallback)
  api/extract/     "import from URL" text extraction
  reader/  vocabulary/  flashcards/
components/        TextReader, TranslationPopup, ImportDialog, Navigation,
                   StoreHydrator, ExtensionBridge (app ↔ extension sync)
lib/
  store.ts         zustand store, persisted to localStorage
  srs.ts           SM-2 scheduling
  text.ts          tokenising, sentence extraction, cloze blanks
  translate.ts     client for api/translate, with a cache
  languages.ts     supported languages + TTS voices
  tts.ts           browser text-to-speech
  samples.ts       sample texts for the reader
extension/
  manifest.json  background.js  shared.js
  content.css  page.css  icons/
  content.js     click-to-translate, the pill, page extraction
  app.html/js    library, review and words
  reader.html/js the distraction-free reader
  settings.html/js
```
