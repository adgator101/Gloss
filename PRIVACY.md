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

The following describes unreleased builds. The beta policy above applies to the released extension.

- The hosted service receives a verified Google account identifier and email, session digests, access metadata, requests and an encrypted account library. The library includes vocabulary, notes, sources, lookup and practice history, settings, schedules, XP and streaks. Gloss manages the keys for synced wordbooks and can read the data to provide the service. Signing in gives access to your wordbook. Older wordbooks remain protected by your original passphrase or recovery key until you choose to update them on the website. Those secrets stay on your device. Optional encrypted backup files keep their own credentials. Dictionary searches can still reach external dictionary services.
- Turn off **Save context sentence** to omit surrounding text, source title and URL from new captures. New source links omit queries and fragments. Review imported materials separately. Practice drafts stay in the current view until explicitly saved.
- The web session uses an HttpOnly cookie. Approving an extension creates a separate revocable session. The extension saves encrypted authorization and a device key in its browser profile. Access lasts up to 30 days. The approved extension reconnects automatically. Manage devices or delete the account in web Account settings.
- The account-enabled Firefox build declares authentication, personal identification, website content, browsing activity and search terms in the browser consent prompt. When you approve this browser, the service uses the installation origin to bind the new session. The database stores a session digest and omits the raw installation identifier.
- Friends is optional. When you create an invitation link, send a request or enable email discovery, Gloss stores the name shown to you separately from your encrypted library. Anyone signed in with the invitation link can preview that name while requests are enabled. A random link identifier can remain in browser history and tab storage. Reset the link to invalidate old invitations, including legacy links containing a handle.
- **Find me by email** is off by default. When enabled, someone who submits your exact email can send a request and see your shared name if it succeeds. Gloss processes the address on its server and looks it up using a keyed digest. It sends no email. Turning this option off or changing your verified address removes that lookup. Your email stays off other users’ contact lists.
- Gloss stores preferences, connections, pending requests, blocks, nudges, timestamps and the summaries you send. A shared recap includes the period, date, number of words recalled, a marker for incomplete recall history when needed, reviews and XP. Trophy cards include earned tiers. Gloss and the selected friend can read these summaries. Friends cards exclude vocabulary, sentences, email and sources. Progress also offers a separate local picture that includes words.
- Each person keeps one current card of each kind and the latest nudge per connection. Replace or withdraw a card, or remove the connection to delete the exchange. A block also removes the connection. Gloss keeps the block until you unblock that person or either account is deleted. Deleting your account removes your profile, library and connections from the active database. Recipients and external services may keep exported copies. PNGs are generated on the device and sent outside Gloss only through your chosen share target.
- Earlier profile data remains in its original storage until you clear it. An explicit import sends the selected information in the encrypted account library. The development launcher uses PostgreSQL on the workstation and two fixed development identities.
- API failures can generate a random support reference. The application logs the reference, time, duration, operation, status and error category. Dynamic word and record identifiers are removed from the operation name. These events omit account identifiers, IP addresses, full URLs, content and credentials. Hosting and proxy logs are configured separately.
- Error export is disabled by default. Operators who enable it send Sentry a support reference, operation category, status and timing for server errors. A separate client build option reports the app surface and failure category through Gloss. It excludes page contents, messages, stack traces and recordings. Confirm provider retention and update the relevant consent and store disclosures before enabling either option.
- A private support tool can inspect active session metadata and revoke sessions for an exact account. Its audit records include staff identity, ticket, target identifier, time, action and outcome.
- Optional AI and speech API features have separate provider boundaries. Review [the security checklist](SECURITY.md) before enabling live services.

## Changes

Any future changes to this privacy policy will be updated in this file in the repository.
