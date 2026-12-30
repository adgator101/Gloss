# Privacy Policy — Gloss

**Effective date:** December 25, 2026

**Contact:** Open an issue at https://github.com/adgator101/Gloss/issues

## Summary

This policy describes the released Gloss browser extension (v0.0.1-beta). A separate [development build note](#development-builds) describes the changes being tested in this repository.

Gloss has **no developer-operated backend servers, no analytics, no advertising SDKs, and no tracking**. We do **not** collect, sell, rent, or share personal data with third parties.

By default, all saved data stays strictly on your device in `chrome.storage.local`. Signing in with Google to sync your data across browsers is **completely optional**.

## What Leaves Your Device

### 1. Dictionary & Pronunciation Lookups
When you explicitly look up a word or short phrase (via the quick-lookup button, keyboard shortcut, right-click menu, double-click, video subtitle click, or popup search), Gloss sends **only that selected word or phrase** to public dictionary services to retrieve definitions, phonetics, examples, synonyms, antonyms, and pronunciation audio URLs:

- **Primary:** [Free Dictionary API](https://dictionaryapi.dev/) (`https://api.dictionaryapi.dev/api/v2/entries/en/{word}`)
- **Fallbacks (when primary returns no result or fails):** [Wiktionary REST API](https://en.wiktionary.org/api/rest_v1/) and [Datamuse API](https://api.datamuse.com/)

If you click the pronunciation audio button:
- When an audio URL is available, your browser fetches that audio file URL.
- When no audio URL is available and TTS fallback is enabled, Gloss uses your browser's built-in **Web Speech API** (`speechSynthesis`). Depending on your browser and operating system, some TTS voices may be synthesized remotely by your browser/OS vendor under their privacy policy.

If you click external links such as **Source**, **Wiktionary**, or **Google**, your browser opens those third-party sites under their respective privacy policies.

### 2. Optional Google Sign-In & Drive `appDataFolder` Sync
If you **opt in** to connecting a Google account in Gloss Settings, Gloss requests only these OAuth 2.0 scopes:

- `openid`, `email`, `profile` — To display your signed-in account name, email, and avatar in Gloss.
- `https://www.googleapis.com/auth/drive.appdata` — To read and write a single sync file (`gloss-sync.json`) inside your private, hidden **Google Drive `appDataFolder`**.

Gloss cannot see, list, read, or modify any other files in your Google Drive. Synced data goes **directly between your browser and Google's APIs**—never through any developer server—and contains only:
- Your saved wordbook (words, definitions, optional context sentences, source URLs/titles, notes, tags, and spaced-repetition state)
- Lookup history
- Extension preferences
- Learning statistics (review counts and streaks)

When you sign out, Gloss sends a best-effort token revocation request to Google (`https://oauth2.googleapis.com/revoke`) and clears your local OAuth token and account state from `chrome.storage.local`.

### Google API Services User Data Policy (Limited Use)
Gloss's use and transfer to any other app of information received from Google APIs will adhere to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the **Limited Use** requirements. Google user data is used solely to provide user-facing sign-in and private Google Drive `appDataFolder` synchronization features inside Gloss—never for advertising, profiling, data brokerage, or training generalized AI/ML models.

## What Stays Locally on Your Device

Gloss stores the following in `chrome.storage.local` on your device:

- **Lookup history**
- **Saved wordbook** (words you manually bookmark, plus optional notes, tags, context sentence, source URL/title, and spaced-repetition state)
- **Learning statistics** (review counts, daily goal progress, and streaks)
- **Definition cache** and **last viewed definition**
- **Preferences** (selection button, double-click mode, subtitle mode, auto-pause, theme, accent, TTS fallback, font size, compact mode, auto-sync, and optional user-provided Google OAuth Client ID)
- **OAuth session data** (only while signed in; cleared on sign-out)

You can clear your search history, cache, or saved wordbook at any time from the Gloss popup, export/import your wordbook locally as CSV, JSON, or Anki TSV, sign out to revoke access, or remove all local data by uninstalling the extension.

## Permissions Used

- **`storage`**: Persist local preferences, history, cache, learning stats, wordbook, and optional OAuth session state on your device.
- **`offscreen`** *(Chromium only)*: Play pronunciation audio without being blocked by webpage Content Security Policies.
- **`contextMenus`**: Provide the right-click **Explain "..." with Gloss** action.
- **`identity`**: Launch the cross-browser OAuth 2.0 flow (`identity.launchWebAuthFlow`) when you voluntarily choose to sign in with Google.
- **Content script (`<all_urls>`, `all_frames`, `match_about_blank`, `match_origin_as_fallback`)**: Display the isolated Shadow DOM definition tooltip, quick-lookup pill, and optional movie subtitle lookup on webpages and embedded video players.

## Firefox Data Collection Disclosure

Firefox builds (`browser_specific_settings.gecko.data_collection_permissions`) declare `"required": ["none"]` because core dictionary lookup requires no account or background collection, and `"optional": ["authenticationInfo", "personallyIdentifyingInfo"]` to reflect opt-in Google Sign-In and Drive `appDataFolder` synchronization.

## Development builds

The following describes unreleased builds in this repository. The beta policy above applies to the released extension.

- The extension and bundled Studio share a local wordbook. Standalone Studio keeps a separate copy in IndexedDB. Both keep readable words and aggregate stats, including up to 14 active dates and daily review counts. XP is calculated from correct reviews. The last 100 detailed practice sessions are encrypted locally. Saved session records contain target words and outcomes. They omit typed answers and tile choices.
- Studio uses those records to show how you’ve practiced each word. **Write your own** is a self-check. A draft stays in the current view unless you review it and choose **Save and practice**. That action saves it as readable wordbook context, which can be exported or synced with the word. The pronunciation button in focused practice uses voices the browser identifies as local.
- Turning off **Save context sentence** prevents new bookmarks and lookups from saving page links, titles and surrounding sentences. The selected word or phrase still goes to dictionary services. Existing records remain until you remove them.
- Extension sign-in stores Google account state and access tokens in browser session storage. A restart ends this session. A local encryption key can remain until you lock sync or sign out. Encrypted backups and encrypted Drive sync can include practice history. Legacy readable sync omits detailed practice history. Standalone Drive sync uses an optional server for sign-in and encrypted transfers. See [Drive sync in development builds](SECURITY.md#drive-sync-in-development-builds).
- The separate [Phase 4 API](apps/api/README.md) includes optional model and speech services. The current clients do not send practice answers or microphone data to those endpoints. Enabling those features will require a disclosure of the providers, inputs, retention settings and controls before release.

## Changes

Any future changes to this privacy policy will be updated in this file in the repository.
