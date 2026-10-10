# Scrollingo

Learn a language by reading what you actually care about. Click any word on any
website to translate it, and every word you look up becomes a flashcard.

![Clicking a word on a Spanish article shows its translation](docs/translate.png)

Scrollingo is a Chrome extension (`extension/`). There's also an optional
Next.js web app (`app/`) with the same reader, word list and flashcards.

## Install the extension

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick the `extension/` folder.
3. Pin Scrollingo to the toolbar.

After pulling new code, press reload on the extension's card and refresh any
open tabs.

## Using it

Click the toolbar icon (or press <kbd>Alt</kbd>+<kbd>S</kbd>) to turn Scrollingo
on for the page you're on. A small "Scrollingo is on" pill appears in the
corner. It turns off when you leave the page; to keep it on everywhere, use
**Turn on everywhere** in Settings.

- **Click a word** to translate it. **Drag across words** for a phrase.
  **Alt+click** a link to translate it instead of opening it.
- Every lookup is saved with its sentence and highlighted on the page. Undo
  with the "✓ Saved" button.
- Drag the pill anywhere. Near a corner it snaps there, and the position is
  remembered.

### Reader

Click the pill, then **Read this page in Scrollingo** (also on the right-click
menu). The article opens in a clean reader tab without menus or ads, and is kept
in your **Library**.

![The same article in Scrollingo's reader](docs/reader.png)

### Review

Saved words come back as spaced-repetition flashcards (SM-2), graded Again /
Hard / Good / Easy. "Fill the gap" shows the sentence you found the word in with
the word blanked out; "Show the word" is a classic front/back card. **Words**
lists everything you've saved, with search, inline editing and CSV export.

![A fill-the-gap flashcard](docs/review.png)

Library, Review and Words are on the right-click menu of the toolbar icon and in
the pill's panel. Everything is stored in the browser; there are no accounts.

## Web app (optional)

```bash
npm install
npm run dev
```

Then open http://localhost:3000. It has its own reader (paste a text, import a
page by URL, or try a sample), vocabulary list and flashcards, stored in
localStorage.

While the app is open in the same browser as the extension, words sync both
ways. If the app isn't at `http://localhost:3000`, change the address in the
extension's Settings.

`npm run build && npm start` makes a production build; `npm run lint` lints.

## How translation works

The extension's service worker and `app/api/translate` call Google Translate's
free public endpoint, with MyMemory as a fallback. Both are unofficial free
tiers and rate-limit heavy use. For production, swap in a keyed API (Google
Cloud Translation, DeepL) in `extension/background.js` and
`app/api/translate/route.ts`.

Single words are often mis-detected, so the language is detected once per
document: from the page's `<html lang>` or the first sentence you click in the
extension, and from the opening text in the web app.

## Project layout

```
extension/
  manifest.json  background.js  shared.js
  content.js     click-to-translate, the pill, page extraction
  app.html/js    library, review and words
  reader.html/js the distraction-free reader
  settings.html/js
app/
  api/translate/ translation proxy (Google, then MyMemory)
  api/extract/   "import from URL" text extraction
  reader/  vocabulary/  flashcards/
components/      TextReader, TranslationPopup, ImportDialog, Navigation,
                 ExtensionBridge (app and extension sync)
lib/
  store.ts       zustand store, persisted to localStorage
  srs.ts         SM-2 scheduling
  text.ts        tokenising, sentence extraction, cloze blanks
  translate.ts   client for api/translate, with a cache
  languages.ts   supported languages and TTS voices
```
