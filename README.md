# Scrollingo

Learn a language by reading what you actually care about. Click any word on any
website to translate it, and every word you look up becomes a flashcard.

![Clicking a word on a Spanish article shows its translation](docs/translate.png)

- Click a word for its translation, or drag across several for a phrase
- Read any article in a clean view, without menus or ads
- Review what you looked up, in the sentence you found it in
- Light and dark mode, with no account needed

## Install

Scrollingo runs in Chrome and loads straight from this repository.

1. Download or clone the repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `extension/` folder.
4. Pin Scrollingo to the toolbar.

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
- The moon icon in the pill's panel, and on every Scrollingo page, switches to
  dark mode.
- **Drag the pill** to move it; near a corner of the window it snaps into place.
- **Resize the pill** by hovering over it and dragging the yellow dot on its
  corner. Double-click the dot to go back to the normal size.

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

![The saved words list in dark mode](docs/words.png)

To open these pages, right-click the toolbar icon or use the links in the pill's
panel. Everything is stored in the browser; there are no accounts.

## How translation works

Translations come from Google Translate's free public endpoint, with MyMemory as
a fallback. Neither needs a key, but both limit heavy use. For production, swap
in a keyed API (Google Cloud Translation, DeepL) in `extension/background.js`.

Single words are often mis-detected, so the language is detected once per
document: from the page's `<html lang>` or the first sentence you click.

## Development

```bash
npm install
npm run lint
npm test
```

There is no build step: Chrome loads `extension/` as it is.

```
extension/
  manifest.json
  background.js    translation, speech, and every change to saved words and the library
  shared.js        languages, scheduling and helpers used everywhere
  content.js       click-to-translate, the pill, page extraction
  app.html/js      library, review and words
  reader.html/js   the distraction-free reader
  settings.html/js
  page.css         styles shared by the extension's own pages
  palette.css      every colour, light and dark
  theme.js         the light/dark button on those pages
test/              tests for the service worker
```
