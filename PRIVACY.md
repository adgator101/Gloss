# Privacy Policy — Gloss

**Effective date:** December 23, 2026  
**Contact:** Open an issue at https://github.com/adgator101/Gloss/issues

## Summary

Gloss does **not** collect, store, track, sell, or share any personal data. There are no accounts, no analytics, no advertising SDKs, and no developer-operated servers.

## What Leaves Your Device

When you explicitly look up a word or short phrase (by clicking the quick-lookup button, using the keyboard shortcut, right-clicking selected text, double-clicking, clicking a video subtitle word, or typing in the popup), Gloss sends **only that selected word or phrase** to the public [Free Dictionary API](https://dictionaryapi.dev/) (`https://api.dictionaryapi.dev/api/v2/entries/en/{word}`) to retrieve definitions, phonetics, examples, synonyms, antonyms, and pronunciation audio URLs.

If you click the pronunciation audio button, your browser fetches the audio file URL returned by the Free Dictionary API.

If you click external links such as **Source**, **Wiktionary**, or **Google**, your browser opens those third-party sites under their respective privacy policies.

## What Stays Locally on Your Device

Gloss uses `chrome.storage.local` strictly on your device to save:

- **Search history** (up to 12 most recent lookups)
- **Saved wordbook** (words you manually bookmark)
- **Last viewed definition** (so reopening the popup shows your latest lookup)
- **Preferences** (selection button, double-click mode, subtitle mode, auto-pause, theme)

You can clear your search history or saved wordbook at any time from the **Settings** tab in the Gloss popup, or remove everything by uninstalling the extension.

## Permissions Used

- **`storage`**: Persist local preferences, recent searches, and bookmarked words on your device.
- **`offscreen`**: Play pronunciation audio without being blocked by webpage Content Security Policies.
- **`contextMenus`**: Provide the right-click **Explain "..." with Gloss** action.
- **Content script (`<all_urls>`, `all_frames`, `match_about_blank`, `match_origin_as_fallback`)**: Display the isolated Shadow DOM definition tooltip, quick-lookup pill, and optional movie subtitle lookup on webpages and embedded video players.

## Changes

Any future changes to this privacy policy will be updated in this file in the repository.
