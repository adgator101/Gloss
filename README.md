# Gloss

> Instant definitions, phonetics, examples, synonyms, audio, and a personal wordbook for webpages and movie subtitles.

Built as a lightweight, self-contained Chrome extension (Manifest V3).

## Features

- **1-click floating selection button**: Highlight any word or short phrase (up to 4 words) and click the tiny Gloss icon—works on articles, docs, Gemini Artifacts, and sandboxed iframes with zero keyboard shortcut conflicts.
- **Double-click & shortcut lookup**: Hold `Alt` and double-click any word (configurable: `Off` / `Alt + Dbl` / `Always`), press `Ctrl+Shift+E` (`Command+Shift+E` on macOS), or right-click → **Explain "..." with Gloss**.
- **Interactive dictionary card**: Multiple definitions per part of speech, expandable **More definitions**, usage examples, **clickable synonym & antonym navigation with Back button**, phonetic transcription, animated pronunciation audio, **Copy**, and **Bookmark to Wordbook**.
- **Smart inflection fallback**: Automatically retries base stems for common forms (`cats` → `cat`, `running` → `run`, `explained` → `explain`, possessives) and offers one-click **Wiktionary** & **Google** links plus inline search if not found.
- **Movie Subtitle Mode**: Performance-first, cached word hit-testing for DOM captions (YouTube, Netflix, Prime Video, Disney+, Hulu, Apple TV+, Video.js, Plyr, JW Player, Vidstack, Artplayer, DPlayer, open Shadow DOM players, and custom centered overlays) plus native HTML5 `<track>` WebVTT captions—even in fullscreen. Optional **Auto-pause** pauses while reading and resumes on close.
- **Wordbook (Saved tab)**: Save words across webpages and movies, filter them, click to review, and **export to CSV** (ready for Anki or flashcards).
- **Light / Dark / Auto themes**: Matches your system theme automatically or lets you switch manually from the popup header or Settings tab.
- **Self-contained content script**: Bundled as a single IIFE (`content.js`) with **no dynamic `import()`** and **no `web_accessible_resources`**, executing cleanly inside strict-CSP sites and sandboxed `srcdoc`/`blob:` iframes (like Gemini Artifacts and embedded video players).

## Keyboard Shortcuts

| Action | Default Shortcut |
| --- | --- |
| Explain the selected word | `Ctrl+Shift+E` (`Command+Shift+E` on macOS) |
| Open Gloss popup | `Ctrl+Shift+Y` (`Command+Shift+Y` on macOS) |

Customize anytime via **Settings → Customize** in the popup (opens `chrome://extensions/shortcuts`).

## Permissions

- **`storage`**: Stores your search history, saved wordbook, latest explanation, and preferences locally on your device.
- **`offscreen`**: Creates an offscreen document solely to play pronunciation audio without host-page CSP restrictions.
- **`contextMenus`**: Adds a right-click **Explain "..." with Gloss** menu item for selected text.
- **Content script (`<all_urls>`, `all_frames`, `match_about_blank`, `match_origin_as_fallback`)**: Renders the isolated Shadow DOM tooltip, quick-lookup button, and optional subtitle lookup.

## Privacy Policy Summary

- **Data collected**: None. Gloss has no accounts, analytics, tracking, or developer servers.
- **External requests**: Only the word or short phrase you look up is sent to the [Free Dictionary API](https://dictionaryapi.dev/) (`https://api.dictionaryapi.dev/api/v2/entries/en/...`).
- **Local storage**: Recent searches, saved words, and settings stay strictly in `chrome.storage.local` and can be cleared anytime in Settings.

## Development

```bash
npm ci
npm run typecheck
npm run lint
npm run build
```

Load locally: open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/`.

## Packaging for Chrome Web Store

```bash
npm run build
cd dist && zip -r ../release/gloss-v0.0.1-beta.zip .
```
