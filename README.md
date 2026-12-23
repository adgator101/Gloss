<div align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="Gloss icon" />
  <h1>Gloss</h1>
  <p>Instant definitions, phonetics, examples, pronunciation audio, and a personal wordbook for webpages and movie subtitles.</p>
  <p>
    <img src="https://img.shields.io/badge/version-0.0.1--beta-2563eb?style=flat-square" alt="Version 0.0.1-beta" />
    <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4f46e5?style=flat-square" alt="Manifest V3" />
    <img src="https://img.shields.io/badge/tracking-none-16a34a?style=flat-square" alt="No tracking" />
  </p>
</div>

---

## Features

- **Quick Lookup Pill** — Highlight any word or short phrase (up to 4 words) and click the floating Gloss button beside it.
- **Double-Click & Shortcut** — Hold `Alt` and double-click a word (`Off` / `Alt + Dbl` / `Always`), press `Ctrl+Shift+E` (`Command+Shift+E` on macOS), or right-click → **Explain "..." with Gloss**.
- **Rich Definitions** — Multiple definitions per part of speech, expandable meanings, usage examples, phonetics, pronunciation audio, copy button, and clickable synonyms & antonyms with back navigation.
- **Smart Matching** — Retries common base forms automatically (e.g., `running` → `run`, `cats` → `cat`) and offers quick Wiktionary and Google links when a word isn't found.
- **Movie Subtitle Mode** — Click words in captions across YouTube, Netflix, Prime Video, Disney+, Hulu, Apple TV+, Video.js, Plyr, JW Player, Vidstack, Artplayer, DPlayer, custom caption overlays, and native HTML5 `<track>` WebVTT captions—even in fullscreen. Optional **Auto-pause** pauses while reading and resumes when closed.
- **Saved Wordbook** — Bookmark words from anywhere, filter your list, review definitions, and export to **CSV** for Anki or flashcards.
- **Themes** — Automatic **Light / Dark / Auto** mode in both the popup and the floating card.
- **Style Isolation** — Renders inside an isolated Shadow DOM so it never alters webpage styles.

## Install (Beta)

1. Download `gloss-v0.0.1-beta.zip` from the [Releases](https://github.com/adgator101/Gloss/releases) page and unzip it.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the extracted folder.

## Keyboard Shortcuts

| Action | Default Shortcut |
| --- | --- |
| Explain selected word | `Ctrl+Shift+E` (`Command+Shift+E` on macOS) |
| Open Gloss popup | `Ctrl+Shift+Y` (`Command+Shift+Y` on macOS) |

You can rebind shortcuts anytime via **Settings → Customize** in the popup.

## Permissions & Privacy

Gloss has no accounts, analytics, ads, or backend servers. Only the word or short phrase you look up is sent to the [Free Dictionary API](https://dictionaryapi.dev/). Everything else (history, saved words, settings) stays in `chrome.storage.local`.

- **`storage`** — Saves recent searches, wordbook bookmarks, and preferences locally.
- **`offscreen`** — Plays pronunciation audio without being blocked by webpage CSP rules.
- **`contextMenus`** — Adds the right-click **Explain "..." with Gloss** action.
- **Content script** — Displays the quick-lookup button, tooltip, and optional subtitle lookup.

See the full [Privacy Policy](PRIVACY.md).

## Development

```bash
npm ci
npm run typecheck
npm run lint
npm run build          # Chromium (Chrome, Edge, Opera, Brave) -> dist/
npm run build:firefox  # Firefox MV3 -> dist-firefox/
```

To package upload zips:

```bash
cd dist && zip -r ../release/gloss-v0.0.1-beta.zip .
cd dist-firefox && zip -r ../release/gloss-firefox-v0.0.1-beta.zip .
```

## Notes

- Subtitle lookup supports DOM-rendered and native WebVTT captions. Hardcoded/burned-in video pixel subtitles and `<canvas>`-rendered captions are not supported.
- Uses React 19, TypeScript (strict), Tailwind CSS v4, Lucide icons, and Vite 8.
