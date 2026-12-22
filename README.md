# Gloss

> Instant definitions, phonetics, examples, synonyms, and pronunciation audio for highlighted webpage words and movie subtitles.

Formerly `word-explainer`. Built as a lightweight Chrome extension (Manifest V3).

## Features

- **Instant in-page tooltip**: Highlight a word or short phrase (up to 4 words) and press `Ctrl+Shift+E` (`Command+Shift+E` on macOS), or right-click and choose **Explain "..." with Gloss**.
- **Works inside iframes & Gemini Artifacts**: Multi-frame trigger coordination (`match_about_blank` + `match_origin_as_fallback`) ensures only the frame with your highlighted text responds—no bogus "Highlight a word first" popup in the parent page.
- **Movie Subtitle Mode**: Click any word in DOM subtitles (YouTube, Netflix, Prime Video, Disney+, Hulu, Apple TV+, Video.js, Plyr, JW Player, Vidstack, Artplayer, DPlayer, and generic/custom overlays via geometric hit-testing), open Shadow DOM players, or native HTML5 `<track>` WebVTT captions—even in fullscreen. Optional **Auto-pause** pauses the video while you read and resumes when you close the tooltip.
- **Quick popup lookup**: Click the toolbar icon (or press `Ctrl+Shift+Y` / `Command+Shift+Y`) to search words directly and toggle Subtitle Mode / Auto-pause.
- **Rich definitions**: Shows up to 3 meanings with usage examples, synonyms, phonetic transcription, and source link.
- **Pronunciation audio**: Plays audio through an MV3 offscreen document so strict host-page Content Security Policies never block playback.
- **Search history**: Saves your 10 most recent lookups locally with one-click re-search, single-item removal, and clear-all.
- **Style isolation**: Mounts inside an open Shadow DOM so it never breaks webpage styles or gets broken by them, and automatically reparents into fullscreen video players.

## Keyboard Shortcuts

| Action | Default Shortcut |
| --- | --- |
| Explain the selected word | `Ctrl+Shift+E` (`Command+Shift+E` on macOS) |
| Open Gloss popup | `Ctrl+Shift+Y` (`Command+Shift+Y` on macOS) |

> Note: Chrome caches `suggested_key` bindings on initial install. If you reload an existing unpacked extension after a shortcut change, update it manually at `chrome://extensions/shortcuts` or remove and re-add the extension.

## Permissions

- **`storage`**: Stores your recent search history, last explanation, and subtitle preferences locally on your device.
- **`offscreen`**: Creates an offscreen document solely to play pronunciation audio without being blocked by webpage CSP rules.
- **`contextMenus`**: Adds a right-click **Explain "..." with Gloss** fallback menu item for selected text.
- **Content script (`<all_urls>`, `all_frames`, `match_about_blank`, `match_origin_as_fallback`)**: Shows the floating definition tooltip and optional subtitle word lookup on pages, sandboxed iframes (such as Gemini Artifacts), and embedded video players.

## Privacy Policy Summary

- **Data collected**: None. Gloss has no accounts, analytics, tracking, or developer servers.
- **External requests**: Only the specific word or short phrase you choose to look up is sent to the [Free Dictionary API](https://dictionaryapi.dev/) (`https://api.dictionaryapi.dev/api/v2/entries/en/...`) to retrieve its definition and audio URL.
- **Local storage**: Recent searches, the latest definition, and subtitle preferences are stored strictly in your browser via `chrome.storage.local` and can be cleared anytime from the popup.

## Subtitle Compatibility Notes

- **Supported**: DOM-rendered captions (YouTube, Netflix, Prime Video, Disney+, Hulu, Apple TV+, Video.js, Plyr, JW Player, Vidstack, Artplayer, DPlayer, custom text overlays including open Shadow DOMs) and native HTML5 `<video>` `<track>` WebVTT captions, including fullscreen mode and embedded player iframes.
- **Not supported yet**: Subtitles rendered onto a `<canvas>` (e.g., libass/SubtitlesOctopus) or burned directly into video pixels (those require OCR / frame capture).

## Development

```bash
npm ci
npm run typecheck
npm run lint
npm run build
```

To load locally in Chrome:

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `dist/` directory.

## Packaging for Chrome Web Store

```bash
npm run build
cd dist && zip -r ../release/gloss-v1.2.0.zip .
```
