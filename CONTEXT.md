# Gloss — Monorepo Context, Product Vision & Master Plan

Use short, purpose-based branches such as `feature/device-history`, `fix/studio-save-recovery` or `ci/release-preflight`. Keep P0 and P1 as issue priorities. Start independent work from updated `main`. For a dependent change, target the preceding branch for review so each diff contains one change. After a parent merges, retarget the child to main and verify its diff. If the parent was squashed, replay only the child commits onto current main.

This file is the **single source of truth** for designers, developers, and AI assistants working on **Gloss** inside this monorepo:
- `packages/core` (`@gloss/core`) — shared Chrome-free types, SM-2, dictionary normalization, sync merges, validation, export/import and encrypted vaults
- `packages/backup-ui` (`@gloss/backup-ui`) — shared backup and recovery dialogs for the extension and the app
- `apps/extension` (`@gloss/extension`) — Chrome & Firefox MV3 browser extension
- `apps/web` (`@gloss/web`) — the Gloss app (Words Arsenal and practice)
- `apps/api` (`@gloss/api`) — Phase 4 backend API (PostgreSQL + FORCE RLS schema, revocable PKCE auth, E2EE vault sync, cached dictionary proxy, AI sentence coach, ephemeral speech assessment)
- `apps/landing` (`@gloss/landing`) — public marketing website (formerly standalone `gloss-website`)

> **Important:** Keep public marketing copy in `apps/landing` accurate to what is **actually shipped** today (Section 2). Future phases (Section 6) describe planned product capabilities, not live beta features.

---

## Current development build

The [account flow](README.md#where-words-and-progress-live) supersedes local-first and Drive designs in the beta and historical phase notes. Studio and the extension use one PostgreSQL-backed encrypted library. The local launcher and release prerequisites are documented in [the API setup](apps/api/README.md). Phase 3 remains skipped.

### Account and Friends handoff

- Migration 005 separates invitation keys from shared names. Use **Friends → Add friend** with an existing account. A shared name is published on invitation or opt-in discovery. Account edits update it only by explicit choice. Legacy links survive until reset. The local launcher supports a second test identity on the Friends sign-in page in a private window.
- [Friends browser tests](e2e/friends.ts) cover sign-in return, consent, privacy, permissions, sending, withdrawal, nudges and link reset. [PNG preparation](apps/web/src/usePng.ts) is shared with Progress. Keep the word-containing weekly download separate from friends cards.

- The hosted extension uses **Connect with Gloss** and website approval. Manual pairing is a fallback. Authorization lasts up to 30 days and reconnects automatically. Test with a real Google client and signed extension before rollout. Enable `GLOSS_FIREFOX_APPROVAL=1` for Firefox. Run `npm run test:firefox-account` after `npm run test:account` to verify two new profiles. See [deployment](docs/studio-deployment.md).
- [Account-managed wordbooks](README.md#signing-in) open on sign-in. The API needs a separate persistent encryption key. Only legacy libraries prompt for a one-time passphrase or recovery key on the website. See `e2e/accountMigration.ts`.
- The website manages sessions, one-time legacy migration and account deletion. Apply [Drizzle migrations](apps/api/README.md#postgresql-setup) with a separate owner. Keep migrations append-only. Use the transaction-scoped ORM for devices and connections and keep PostgreSQL tenant policies enabled.
- [Friends](README.md#friends-trophies-and-recap-cards) is opt-in. Shared summaries are server-readable. Incoming requests, blocked contacts and shared cards are paginated. Today suggests a daily or recently completed recap and displays a dismissible activity notice. Private study history stays encrypted. Recap art is rendered on-device. Run `npm run test:account` for fresh and upgrade migrations, approval, recovery, and two-profile sharing.
- [Monitoring](docs/operations.md) is optional. Keep request bodies, URLs, credentials and learning data out of telemetry.

## Start here — Studio handoff, 30 December 2026

**Read this section before continuing.** It records the development checkout at handoff. The phase descriptions below also contain old designs, beta behavior and proposed features. The latest work has not been deployed or approved by the user. The immediate design scope is **Gloss Studio** in `apps/web`, including the same Studio bundled in the extension. Leave the landing site and popup design alone unless explicitly asked.

### Engineering and data quality

The user expects maintainable code and explicit reasoning about scale. For persistence changes, trace the actual client writes through PostgreSQL, check query and payload growth, exercise rollback and competing writes, and verify tenant isolation using a restricted role. Keep SQL parameterized and in the API storage layer. Keep learning data encrypted and document metadata visible to the server. Separate measured results from performance assumptions.

The [current account schema](apps/api/README.md#how-the-account-library-scales) uses six partitions for encrypted library rows, including history and index pages added by migration 006. The API keeps the wrapped key header separate from routine writes. The launcher must restart to install schema changes. The first successful edit by a current client converts an older account. Apply migrations first, then deploy the API before updating Studio and both extensions. Reload open reading tabs after the extension update.

See [error references and support access](SECURITY.md#error-references-and-support-access) for the diagnostic fields. The development API emits sanitized JSON failures. Use `UserError` for authored client messages and `userMessage` for catch boundaries. Avoid displaying raw server or exception text.

### Follow-up in the development checkout

- **Today** remembers the Classic or Compact layout for the tab. Both share the same practice state. The illustrated default offers a short Focus set and shows a time-dependent reading scene. Keep the answer out of recall clues. Flashcard retries retain the original rating and check for an existing attempt before crediting XP.

- **Account** is a page at `/account` or `#account` inside the extension. `/link` brings the pairing panel forward on phones. Hosted sign-in restores the requested account page. A display name is optional and lives in the encrypted payload. Backups, legacy import and the daily goal use the existing shared actions. Local Chromium links automatically and hosted codes expire after two minutes.
- **Progress** keeps the weekly and activity sections first. The review forecast uses dated columns with actual zero baselines, following [ONS chart guidance](https://service-manual.ons.gov.uk/data-visualisation/chart-types/bar-charts). [Optional details](https://design-system.service.gov.uk/components/details/) hold extra drills and recall distribution. The [PNG save control](apps/web/src/PngSave.tsx) requests [Save As](https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker) within the click and offers a direct download if the picker stalls. Browser automation checks dispatch, cancellation, file content and fallback. The operating system dialog needs a separate manual timing check.
- **Selection context** uses [bounded walks around the selection](apps/extension/src/services/selectionContext.ts). When the selected word is alone in a heading or table cell, omit the quote. Existing saved text is untouched.
- **Capture** checks access for the displayed word. Connect from the card, then return to finish a pending save. Closing the card or changing the lookup cancels the pending intent. Retrying a lost save reply keeps an existing record. Removal is explicit. Hold Alt or Option for video caption interaction, or use the lookup shortcut with nothing selected. Native caption buttons disappear on release or blur.
- **Streaks and medals** live in `Medals.tsx`, `Level.tsx` and core `progress.ts`. An optional timestamped streak target syncs independently of the daily goal. Medals are derived from best streak, total reviews and correct reviews. Changing targets awards no days or XP.
- **Compatibility**. Rebuild the site and both extensions together. The strict payload schema in older builds predates display names and streak targets. Reload unpacked extensions and refresh existing reading tabs after rebuilding.

### What the user wants and what still bothers them

The core experience is to save an English word while reading, open Studio on any device, remember the word without help, use it in a sentence, and see whether it sticks days later. Each visit should make the next useful action obvious. The user has repeatedly asked for a substantial redesign and a reason to come back every day. Passing automated tests does not establish that the experience feels good.

| User feedback | Response in the current checkout | What still needs validation |
| --- | --- | --- |
| The first screen felt like a website demo. The flow alternated between too many competing controls and a nearly empty page. | Today has an illustrated practice scene with Pip, a single main action, a playable recall clue, weekly stamps and direct game buttons. | Recheck the exact small-library case below, the empty screen, the caught-up state and a full week on desktop and phone. Make sure the word and practice remain the focus. |
| Colors, layout, XP and streaks felt generic, disorganized and low effort. The goal editor looked like another cheap form. The user called this “edit streak.” | The goal editor now previews today’s progress in a ring with Pip, four illustrated paces, step buttons and exact keyboard entry. The streak is earned from activity. | The user has not approved the new picker. Check whether people understand what counts, how to adjust the goal and how to continue a streak. The challenge picker sets the target. Only activity can earn a day. |
| The first bookshelf version put too much on Today, used a heavy slab font, showed XP as text in the header, blended Progress sections into the page and rotated words. The user liked the book idea, Daily recall and Sentence builder. | Four cards on Today, Figtree, level badges with ranks, white sections on a tinted page and books lying flat. | The user has not reviewed this version yet. |
| Progress was noisy. After sections were collapsed the user said the app was hiding data people value. | The current version puts date selection, review activity, lifetime totals, first-try skills and missed words back in view. Details open on demand. | Keep the data useful and legible. A learner should be able to answer “Am I improving?”, “Which words do I remember later?” and “What should I do next?” Check with real learners before claiming a retention improvement. |
| Wordbook was a repetitive, flat table. | Study cards are the default, with a compact list alternative, search, filters, word history, editing and practice. | Check large collections, long definitions, phrases, multiple tags, and small screens. The layout toggle is temporary UI state. |
| Flashcards and Sentence builder deserve their own experiences. The user explicitly reminded us after they were postponed. | Both now launch directly on Today and have dedicated full-screen play experiences. They share the underlying schedule and XP. | **Keep both prominent.** Test discoverability, repeated play, feedback, completion and recovery after mistakes for each. They use dialogs within Studio and have no independent URLs or deck management. |
| Avoid heavy use of AI-generated imagery. Commit work regularly, run browser and security tests, and fix failures. | Artwork uses local SVG and CSS, with reduced-motion support. See commit and test status below. | Continue with small reviewable commits. Keep security fixes separate from visual work. |

**Reproduction case from the screenshots.** Use five saved words such as lucid, glean, nuance, deft and linger. Make three due, all five previously missed, seven reviews today, a goal of ten, zero XP and a one-day streak. The old Today view hid scheduled answers and could lose the entire recent list. Preserve answer protection while keeping useful actions visible. Check the goal picker, Progress and Wordbook with the same library. Compare both 320–390 px phones and a laptop. Use a disposable test account.

### Implemented before this redesign

- **Stack and accounts.** TypeScript monorepo, React and Vite Studio, Chromium and Firefox MV3 clients, shared learning and encryption code in `packages/core`, account client in `packages/account`, Node API and PostgreSQL in `apps/api`. PostgreSQL is the system of record. `psql` is its command-line client. Hosted Studio creates or unlocks the encrypted wordbook. Website approval lets the extension exchange a single-use code automatically. Each device authenticates and unlocks the same library.
- **Persistence.** The account API stores a versioned encrypted library at `/v1/library`. It covers words, sources, notes, schedules, practice, XP, streaks, goals, lookups and preferences. Saves require server confirmation. Conflicting versions require refresh. Account builds have no localStorage or IndexedDB fallback for the learning library. Confirmed legacy import, encrypted backups, session credentials and isolated offline regression builds are distinct cases. Historical Drive and local-only descriptions below do not describe the current account path.
- **Learning.** Capture and edit words with optional reading context, tags and notes. Practice meaning, typed recall, contextual gaps, sentence reconstruction, forms and phrases. Focus supports short sets, review scheduling, retries and a recap. Writing a private draft earns no XP and saving it as context is explicit. Word history and targeted missed-word practice use the encrypted exercise log.
- **Security.** Earlier fixes include account-bound uploads, trusted tooltip input, sanitized capture URLs, verified production database TLS, restricted runtime roles, forced row-level security, quotas, pagination and server revisions. See [SECURITY.md](SECURITY.md) for findings, commit references, threat boundaries and release checks. Phase 4 also has API foundations for dictionary, phraseology, sentence feedback and speech assessment. Live providers and production operation remain unverified.

### Latest Studio implementation and where to look

| Area | Source and behavior |
| --- | --- |
| Today | `Today.tsx`, `today.css`, `Goal.tsx`, `Level.tsx`, `Games.tsx`, `dailyRecall.ts`. The four main cards cover what to do, your level, Daily recall and Play. Friends activity and eligible recap links appear when relevant. The pile shows due words only as page edges, so no answer reaches the page. |
| Books | `Shelf.tsx`, `books.ts`, `shelf.css`. A word is a book: length for the review interval, thickness for practice, colour for part of speech. Books lie flat so words read horizontally. Standing spines are an optional Wordbook view. |
| Games | `GameFrame.tsx`, `Builder.tsx`, `Match.tsx`, `Cards.tsx`, `Practice.tsx`, `RoundSummary.tsx`, `sound.ts`. Shared header with a live level meter, itemized XP after every answer, tiles that drag, tap or type, a timed matching round, cards that can be thrown, and books that grow in the results. |
| XP and ranks | `packages/core/src/xp.ts`, `rank.ts`, `Level.tsx`. XP pays for recall and long gaps. Levels take 100 XP, then 25 more each time. Eight ranks dress Pip and unlock no features. |
| Progress | `Progress.tsx`, `Activity.tsx`, `Insights.tsx`, `shareWeek.ts`, `packages/core/src/insights.ts`. Weekly recap with a picture to save, study calendar, memory estimates, forecast, collection facts, personal bests, skills and ranks. |
| Friends | `friends/Friends.tsx`, `friends/Contacts.tsx`, `friends/recap.ts`, `friends/poster.ts`. Cards use local calendar periods and distinct tested recalls. Ratings count toward reviews and XP. A plus sign marks incomplete recall history. |
| Wordbook | `Wordbook.tsx`, `WordHistory.tsx`. Stack, shelf, card and list views share search, tags, filters and sorting. A word opens one page with its meaning, source, memory curve and practice days. |
| Extension | `Popup.tsx`, `PopupSettings.tsx`, `Door.tsx`, `FloatingToolTip.tsx`, `WordDefinitionCard.tsx`. One popup screen for lookup and starting practice. Approve on the website to connect the popup. Local Chromium links automatically. The in-page card offers a choice of meaning. Statistics, quizzes, editing, backups and the goal live only in the app. |
| Captions | `captionService.ts`, `CaptionStrip.tsx`. YouTube draws captions without exposing a text track or times, so `LineClock` notes when each line appears during playback. A line first seen halfway after a seek has no known start and offers no replay. |
| Recall on a page | `RecallCard.tsx`, `reviewSavedWord` in `wordService.ts`, `review_word` in `background.ts`. A due word asks for its meaning before the definition appears. It is stored as a flashcard session with an ID, so a retry after a lost reply counts once. |
| Addresses | `route.ts`, `Link.tsx`. The website uses `/wordbook`, `/progress`, `/friends`, `/practice`, `/focus`, `/account` and `/link`. The copy inside the extension is a single file with no server, so it keeps the page after a `#`. Old `/#wordbook` links are upgraded. Sign-in still returns to `/#sync` or `/#sync-error`, which are messages and not pages. |
| Shared look | `packages/mascot`. Pip, ranks and the level badge for the app and the popup. |

The product is called **Gloss** everywhere people can see. `studio` survives only in paths, settings and older notes.

**Visual rules from user review.** Figtree everywhere, with Besley only for the Daily recall clue and Sentence builder. White sections on a tinted page. Few things per page, one main action. No rotated words by default.

**Scoring and data limits.** See [README.md](README.md#today-wordbook-and-progress) for the XP table. Attempts record time, response time, days since the last review, hints, ratings and XP. The log keeps 250 sessions and the daily ledger 371 days. Flashcards are logged but never count as a tested skill. Libraries without recorded XP start from ten per correct answer. Older attempts and days have no times or XP, so treat a missing value as unknown, not zero. Memory percentages are uncalibrated estimates.

### Git and verification at handoff

- Account and Friends work is on `studio/today-and-account-safety`. Check `git log origin/main..HEAD` and `git status --short` before continuing.
- The sync upgrade on Node 26 passed type checking, lint, 174 unit tests, 51 Studio browser tests, seven Chromium extension tests and the Firefox smoke test. PostgreSQL passed 30 standalone checks, 32 with Chromium and 31 with Firefox. These suites overlap. The migration rehearsal recovered a private copy of the stopped cluster, applied all six migrations twice, checked runtime row security and found no bad checksums. The [sync measurements](apps/api/README.md#how-the-account-library-scales) use synthetic data. A test for the traversal tooltip covers unrelated selections and table labels joined without spaces. Existing saved sentences remain unchanged.
- The later layout and capture pass on Node 26 passed type checking, lint, 169 unit tests, 51 Studio browser tests, seven Chromium extension tests and 31 PostgreSQL checks with Chromium. Fixtures cover short headings next to a table, repeated words, a long paragraph, picker stalls, PNG fallback, stacked and aligned actions, keyboard selection of forecast dates and the Today switch.
- On 30 December 2026 a clean Node 24 installation passed type checking, lint, 169 unit tests, 49 app browser tests including accessibility and security checks, seven Chromium extension tests and the Firefox smoke test. The PostgreSQL suite passed 29 standalone checks, 31 with Chromium account and Friends journeys and 30 with Firefox account coverage. A recovery rehearsal verified backup checksums, all five migrations, repeat upgrades and runtime row security. Local and placeholder HTTPS builds passed the bundle security checks. npm audit reported zero vulnerabilities. Identity and dictionary providers were simulated. The browser fixtures covered a lost save reply, linking from a reading tab, profile changes, private invitations, sharing, blocking and selecting the adjective for “cohesive” in a 390 × 440 dark viewport.
- Not yet verified: captions on live YouTube, because it sends no caption text to automated browsers, the right-click menu in a real browser, the new screens with real learners, long-term use of the XP rules, and hosted sign-in.

### Next actions in order

1. **Verify the working tree.** Follow [README.md](README.md) for Node and PostgreSQL prerequisites. From the root run `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:e2e`. For packaged clients follow the [CI order](.github/workflows/checks.yml) and run `npm run build:test-extension`, `npm run test:extension`, `npm run test:firefox`, `npm run test:account` and `npm run test:firefox-account`. Finish with `npm run build:local` to restore local-account artifacts. This runs the security checks with the matching local origin. For a separate repeat use `GLOSS_LOCAL_BUILD=1 GLOSS_STUDIO_ORIGIN=http://localhost:5173 npm run check:security`.
2. **Verify the local experience.** Use `npm run dev` and [localhost:5173](http://localhost:5173). If Vite is already running alone use `npm run dev:local-api`. Check `/v1/health` through Studio and port 8787. Both returned HTTP 200 during this session. The local launcher uses a private PostgreSQL cluster and offers Continue with local account. The health flag for Google auth can be false in this mode. An unavailable service should show an error and retry. Never silently switch users to a browser-only library.
3. **Review the actual interaction with the user.** Start with Flashcards and Sentence builder, the goal and streak experience, and the data on Progress. Test keyboard, touch, reduced motion, long words and repeated tokens, error recovery, day rollover, empty and completed states and cross-device refresh. Check that the first answer, a useful retry and tomorrow’s reason to return are clear. Remaining product ideas include decks, bulk actions, richer lexical details, accent audio and passage import. These are backlog items.
4. **Before a public release**, follow [the security checklist](SECURITY.md#before-release) and [API setup](apps/api/README.md). Run a clean dependency audit, configure HTTPS origins and packaged IDs, verify database roles, migrations, TLS and backup restoration, deploy and verify headers, test live OAuth, pairing, expiry, recovery, account switching and legacy migration. Verify provider consent, retention, quotas, privacy and store disclosures. No public deployment or final domain is confirmed.
5. **Roadmap.** Phase 3 was explicitly skipped. Phase 4 foundations exist, with provider integration and live release validation outstanding. Phase 5 PWA, passkeys, optional reminders and store launch remain planned. Offline study would require a separate decision about the account-only persistence rule. Keep public claims aligned with shipped features.

## 1. The Problem & Product Vision

### The Core Problem
When reading articles, docs, or books in the browser, you hit unfamiliar or genuinely interesting words. Today's loop breaks down:
1. Leave the reading flow to Google the word.
2. Read the definition briefly.
3. Forget the word, never learn how to **formulate it in a sentence**, never master its **phraseology/collocations**, and never practice **articulating or speaking it**.

### What Gloss Solves (The Full Loop)
The browser extension solved **capture & instant explanation without leaving the page** (~20% of the vision). The **full product (~80%)** is a personal **Words Arsenal / Words Treasure** web application (`apps/web`) where users return daily to turn passive lookups into active vocabulary they actually use and speak:

```mermaid
flowchart LR
    C["1. Capture (Extension + Web)<br/>Save words + real context sentence"] --> U["2. Understand<br/>Meaning, phraseology, collocations, register"]
    U --> R["3. Retain<br/>Daily SM-2 spaced repetition"]
    R --> F["4. Formulate<br/>Cloze, sentence builder, write your own"]
    F --> S["5. Articulate & Speak<br/>Listen, shadow, record, pronunciation feedback"]
    S -->|"Weak words re-queued"| R
```

---

## 2. What Gloss Is Today (Shipped v0.0.1-beta)

**Gloss** is a local-first, privacy-respecting **Chrome & Firefox MV3 browser extension** (repo: `https://github.com/adgator101/Gloss`, current version `0.0.1-beta`) for instant word lookup, movie subtitle lookup, personal wordbook management, and spaced repetition learning — with optional zero-backend Google Drive sync.

### Core Extension Capabilities (keep marketing copy accurate)
- **Instant Quick Lookup**: Floating lookup pill beside highlighted text (up to 4 words), `Alt` + double-click (`Off` / `Alt + Dbl` / `Always`), `Ctrl+Shift+E` (`Command+Shift+E` on macOS), and right-click context menu (*Explain "..."* & *Save "..." to Gloss Wordbook*).
- **Multi-Source Smart Lookup**: Free Dictionary API → Wiktionary REST API → Datamuse fallback + spelling suggestions on not-found. Smart stemming (`-ied → -y`, `-ier/-iest → -y`, `-ves → -f/-fe/-ve`, doubled consonants like `running → run`).
- **Offline LRU/TTL Dictionary Cache**: Stored locally in `chrome.storage.local` (`150` entries, `7d` hit TTL, `10m` not-found TTL).
- **Pronunciation Audio & TTS Fallback**: Accent-aware (`US` / `UK` / `AU`) audio playback via Chromium offscreen document (CSP-safe) with automatic Web Speech API (`speechSynthesis`) fallback in UI contexts when no audio URL exists.
- **Movie Subtitle Mode**: Clickable caption words across YouTube, Netflix, Prime Video, Disney+, Hulu, Apple TV+, Video.js, Plyr, JW Player, Vidstack, Artplayer, DPlayer, custom caption overlays, and native HTML5 `<track>` WebVTT captions — including fullscreen. Optional **Auto-pause** while reading and automatic **context sentence capture**. *(Note: burned-in pixel subtitles and `<canvas>` captions are NOT supported.)*
- **Personal Wordbook**: Bookmark words with context sentence, source page URL/title, custom notes, and tags. Search & filter by tag/due/mastered. Export to **CSV** (formula-injection safe), **Anki TSV**, or **JSON**, and import from **JSON** or **CSV**.
- **Spaced Repetition (SM-2) & Quiz**: Flashcard review with `Again` / `Hard` / `Good` / `Easy` scheduling, live interval previews, keyboard shortcuts (`Space`, `1–4`), multiple-choice & context-cloze quizzes, daily goals, streaks, and 7d/14d review activity stats.
- **Optional Google Sign-In & Cloud Sync**: Zero developer servers today. Uses cross-browser `chrome.identity.launchWebAuthFlow` OAuth2 (`openid`, `email`, `profile`, `https://www.googleapis.com/auth/drive.appdata`) to sync wordbook, history, settings, and stats into a private `gloss-sync.json` file in the user's own Google Drive `appDataFolder` with Last-Write-Wins + soft-delete tombstone conflict resolution.
- **UI & Isolation**: 5-tab popup (`Lookup`, `Words`, `Study`, `Stats`, `Settings`), pinnable & draggable floating tooltip card rendered inside an isolated Shadow DOM (never breaks host page CSS), Light / Dark / Auto themes, font-size & compact scaling, WCAG AA contrast, `:focus-visible` rings, keyboard navigation (`Esc`, `Backspace`, `s`, `a`).
- **Permissions**: `storage`, `offscreen` (Chromium only), `contextMenus`, `identity` (optional Google auth). **No** `host_permissions`, **no** analytics, **no** ads, **no** backend servers.
- **Privacy Note**: Follows the **Google API Services User Data Policy (Limited Use)** disclosure for optional Drive `appDataFolder` sync. Core lookups work 100% locally without an account.

---

## 3. Current Extension API Flow Map (Reference)

The extension calls dictionary providers directly through [fetchWordDetailed](apps/extension/src/services/dictionaryLookup.ts). The [dictionary cache](apps/extension/src/services/dictionaryCache.ts) uses memory in account builds and local storage in the offline build. See the [architecture guide](docs/architecture.md) for the Studio and content script boundaries.

```mermaid
flowchart TD
    TRIG["Triggers: FloatingToolTip.tsx / Popup.tsx / Context Menu"] --> BG["background.ts (fetch_word)"]
    BG --> FW["dictionaryLookup.ts: fetchWordDetailed()"]
    FW --> CACHE{"dictionaryCache.ts<br/>LRU+TTL Cache (150 max)"}
    CACHE -->|"Fresh HIT"| OUT["Record successful lookups and return"]
    CACHE -->|"MISS / bypassCache"| FD["1. Free Dictionary API (6s timeout)<br/>up to 6 stemmed candidates"]
    FD -->|"200 Entry[]"| STORE["Cache 7d + return"]
    FD -->|"404 / err"| WIK["2. Wiktionary REST API (5s timeout)<br/>first 2 candidates, English only"]
    WIK -->|"200"| STORE
    WIK -->|"404 / empty / err"| DM["3. Datamuse sp=&md=d (4s timeout)<br/>first 2 candidates (exact def + suggestions)"]
    DM -->|"Exact def"| STORE
    DM -->|"No exact def"| DMS["4. Datamuse sl= (4s timeout)<br/>sounds-like suggestions only"]
    DMS -->|"All transient errors"| THW["Throw (NOT cached)"]
    DMS -->|"Confirmed not found"| NEG["Cache 10m + return suggestions"]
    STORE --> OUT
    NEG --> OUT
```

| Service | Endpoint | Timeout | Usage in Extension |
| :--- | :--- | :--- | :--- |
| **Free Dictionary API** | `GET api.dictionaryapi.dev/api/v2/entries/en/{word}` | 6s | Primary definitions, examples, IPA, audio URLs, synonyms/antonyms. |
| **Wiktionary REST API** | `GET en.wiktionary.org/api/rest_v1/page/definition/{word}` | 5s | Fallback #1; HTML stripped via regex/entity decoder (`normalizeWiktionaryHtml`). |
| **Datamuse API (`sp=`)** | `GET api.datamuse.com/words?sp={word}&md=d&max=5` | 4s | Fallback #2 for exact definitions + spelling suggestions. |
| **Datamuse API (`sl=`)** | `GET api.datamuse.com/words?sl={word}&max=5` | 4s | Last-resort phonetic "Did you mean?" suggestions. |
| **Audio / Offscreen** | `new Audio(url)` via `apps/extension/public/offscreen.js` | 15s | CSP-safe pronunciation playback on Chromium; in-context fallback on Firefox. |
| **Web Speech API (TTS)** | `window.speechSynthesis.speak()` | N/A | Fallback when no hosted audio URL exists (`ttsService.ts`). |
| **Google OAuth 2.0** | `accounts.google.com/o/oauth2/v2/auth`, `userinfo`, `revoke` | 10s | Optional sign-in via `identity.launchWebAuthFlow` (`authService.ts`). |
| **Google Drive API** | `drive/v3/files` & `/upload/drive/v3/files` (`appDataFolder`) | 15s | Syncs `gloss-sync.json` with LWW + tombstones (`syncService.ts`). |

### Extension audit from the shipped beta

Items 1–4 are addressed in development. The extension opens typing practice in the bundled Studio. The Phase 4 service implements several of the lexical endpoints in item 5. Production hosting and client integration are pending.
1. **Double history increment:** `background.ts` calls `saveSearchToHistory` on `fetch_word`, and `ToolBarUI.tsx` calls it a second time after receiving the response.
2. **Unused option:** `preferredAccent` is defined on `FetchWordOptions` in `wordService.ts` but not forwarded by `background.ts` or used inside `fetchWordDetailed`.
3. **Unused message type:** `context_lookup_word` is declared in `packages/core/src/wordType.ts` and handled in `background.ts`, with no caller.
4. **Unimplemented study stub:** `StudyMode` already includes `'typing'`, but `StudyPanel.tsx` only implements `'flashcards'` and `'quiz'`.
5. **Untapped Datamuse endpoints:** `ml=` (means like), `rel_syn=` / `rel_ant=`, `rel_rhy=` (rhymes), and `/sug` (autocomplete) are not used yet.
6. **External API production notes:** Wiktionary requires a descriptive `User-Agent` (needs a backend proxy since browsers forbid custom `User-Agent` headers); Free Dictionary has soft IP rate limits (`429`); Datamuse notes API keys for heavier/commercial traffic.

---

## 4. Security & Encryption Architecture (Mandatory Baseline)

All new web app, sync, practice, AI, and speech features must meet these security and encryption standards from day one.

### 4.1 Client-Side End-to-End Encryption (Zero-Knowledge Personal Data)
Personal vocabulary data — **saved words, context sentences, source URLs/titles, personal notes, tags, practice history, and custom sentences** — should support true client-side encryption before leaving the user's device:
- **Cipher:** Web Crypto API (`crypto.subtle`) using **AES-256-GCM** (authenticated encryption).
- **Nonce / IV:** Fresh cryptographically random **96-bit IV** per encrypted envelope/record (never reuse an IV with the same key).
- **AAD (Additional Authenticated Data):** Bind ciphertext to `{schemaVersion, ownerId/deviceId, recordType}` to block tampering and ciphertext swapping.
- **Key Hierarchy (DEK / KEK Envelope):**
  - Generate a random 256-bit **Data Encryption Key (DEK)** per user vault.
  - Wrap the DEK with a **Key Encryption Key (KEK)** derived from the user's vault passphrase using **Argon2id** (preferred via WASM) or **PBKDF2-SHA256** (`>= 600,000` iterations) with a unique random 128-bit+ salt.
  - Changing a passphrase only re-wraps the DEK — never requires re-encrypting every word.
- **Recovery & Usability:**
  - Generate a one-time printable/downloadable **Recovery Key** on vault setup so forgotten passphrases don't permanently destroy the wordbook.
  - Never send the passphrase, KEK, or unwrapped DEK to any server.
  - Offer **encrypted vault export/import** (`.gloss.enc.json` protected with AES-256-GCM) alongside standard CSV/Anki/JSON exports.
- **Honest Privacy Boundary for AI & Speech Features:**
  - Servers cannot evaluate ciphertext. When a user *explicitly* triggers an AI sentence check or cloud pronunciation assessment, transmit **only the minimal ephemeral text/audio** for that single exercise over TLS to a **zero-retention / no-training** endpoint.
  - **Voice recordings stay local by default** (IndexedDB/in-memory Blob for replay). If sent to a cloud speech scorer, process in memory and discard immediately — never persist raw audio server-side unless the user explicitly opts in to encrypted cloud storage.

### 4.2 Authentication & Session Security
- Upgrade web/backend auth from implicit token flow (`response_type=token`) to **OAuth 2.0 Authorization Code Flow with PKCE (`S256`)** + cryptographic CSRF `state` verification + `nonce` (OIDC).
- Keep web app sessions in **`HttpOnly`, `Secure`, `SameSite=Lax` cookies** — never store long-lived refresh tokens or secrets in `localStorage`.
- Enforce short-lived access tokens, rotated refresh tokens, and server-side token revocation on sign-out.
- **Never** embed `client_secret`, LLM API keys, Azure Speech keys, or Speechace keys in extension or web frontend bundles.

### 4.3 Transport, Headers, Validation & Backend Hardening
- **Transport:** HTTPS/TLS 1.3 everywhere with HSTS (`max-age=31536000; includeSubDomains`).
- **Security Headers:** Strict `Content-Security-Policy` (no unsafe inline scripts), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: microphone=(self), camera=(), geolocation=()`.
- **Database Isolation:** Enforce **Row-Level Security (RLS)** on every user-owned PostgreSQL table. Use separate migration and runtime roles and test tenant isolation with a restricted runtime role.
- **Input/Output Safety:** Strict runtime schema validation (e.g., Zod) on all API payloads, imports, and sync envelopes. Zero `dangerouslySetInnerHTML`. Preserve CSV/TSV formula-injection neutralization (`packages/core/src/exportService.ts`). Strip/sanitize HTML from third-party dictionary sources.
- **Abuse & Cost Protection:** Strict CORS allow-list (exact web origin + extension IDs), per-user rate limiting, strict audio upload byte/duration limits, and daily AI/speech quota caps.
- **Supply Chain & Privacy:** Strict TypeScript, automated `npm audit` / lockfile integrity checks, **no third-party trackers/ads/analytics**, and strict adherence to Google API Services User Data Policy (Limited Use).

---

## 5. Monorepo Layout

```text
word-explainer/
├── apps/
│   ├── api/           # @gloss/api — Phase 4 backend (Postgres+RLS schema, auth, E2EE sync, dictionary/AI/speech)
│   │   ├── sql/001_init.sql
│   │   └── src/
│   │       ├── config.ts
│   │       ├── store.ts
│   │       ├── server.ts
│   │       ├── index.ts
│   │       └── services/ (dictionaryProxy.ts, aiCoach.ts, speechCoach.ts)
│   ├── extension/     # @gloss/extension — MV3 Chrome & Firefox extension
│   ├── web/           # @gloss/web — Gloss Studio core web app (Words Arsenal + Practice)
│   └── landing/       # @gloss/landing — marketing site (moved from gloss-website, .vercel + vercel.json)
├── packages/
│   ├── backup-ui/     # Shared React file and recovery controls
│   └── core/          # @gloss/core — zero chrome.* shared package
│       └── src/
│           ├── wordType.ts
│           ├── srsService.ts
│           ├── exportService.ts
│           ├── dictionary.ts
│           ├── dictionarySources.ts
│           ├── syncMerge.ts
│           ├── schema.ts
│           ├── vault.ts
│           ├── syncKeys.ts
│           ├── drive.ts
│           ├── syncEngine.ts
│           ├── practice.ts
│           └── practiceLog.ts
├── SECURITY.md        # File format, Phase 4 boundaries, and release checklist
├── CONTEXT.md         # this file (single source of truth)
├── PRIVACY.md
└── README.md
```

*(Note: `apps/landing` currently keeps its own `src/data/flashcards.ts` demo mirror; migrate it to `@gloss/core` when convenient. `apps/extension/src/types/wordType.ts`, `srsService.ts`, and `exportService.ts` are thin re-export shims pointing to `@gloss/core` package exports so all existing imports and Node native TS tests continue working unchanged.)*

---

## 6. Phase-Wise Master Plan

### Baseline (Done)
- Extension `v0.0.1-beta` shipped in `apps/extension` (lookup, subtitles, wordbook, SM-2 popup, optional Drive sync).
- The public site in `apps/landing` demonstrates lookups, subtitle practice and flashcards and includes beta install guides.
- Monorepo scaffolded with `packages/core` (`@gloss/core`) extracting shared types, SM-2 scheduler, and export/import service.
- `apps/web` (`@gloss/web`) scaffolded and wired to `@gloss/core`.
- Product vision, API flow map, and security/encryption baseline documented here.

---

### Phase 0 — Finish Core Cleanup & Crypto Envelope *(Implemented in development)*
**Development status (unreleased)**

- Keep `@gloss/web` as a **React + Vite SPA**. Local reading and review use IndexedDB and require no server rendering. Phase 1 adds a same-origin route for standalone Google sign-in and encrypted Drive access. Other backend services remain planned for Phase 4.
- The background worker records lookup history once. Accent preferences apply to fresh and cached results. The unused message was removed.
- Both apps use `@gloss/core` for SM-2, dictionary helpers, merge logic and Web Crypto vaults. See [SECURITY.md](SECURITY.md) for the backup boundary and release checks.
- Studio supports a local collection, editing, daily flashcards and manual transfer with a portable encrypted backup format.

**End goals / Exit criteria:**
- Both extension and web app import shared SM-2, merge, dictionary, and crypto helpers from `@gloss/core`.
- Crypto envelope passes round-trip, wrong-passphrase, tampered-ciphertext, and IV-uniqueness unit tests.
- Extension builds cleanly for Chromium & Firefox with zero regressions.
- Security checklist (CSP, headers, zero bundled secrets) documented and enforced.

---

### Phase 1 — Web App MVP: "Words Arsenal" Dashboard & Encrypted Sync *(In development)*

**Development status (unreleased)**

- **Today** shows the practice queue and sentences from recent captures. **Start practice** opens one word at a time, with due reviews before new captures. Scheduled answers stay out of the list. An empty library offers **Add word** and **Import**. **Daily recall** accepts the first guess on Today. **Flashcards** and **Sentence builder** open directly from Today. **More practice** holds additional modes, sample words and the word of the day. See the [learning design notes](LEARNING.md).
- **Wordbook** shows definitions and skill results in card and list views. **Progress** shows the goal, level, streak, 7 or 14 days of interactive review activity, lifetime counters, first-try skills, milestones and words to revisit. The popup shares progress with bundled Studio. Fonts and icons ship locally.
- The bundled Studio opens from the popup and shares captured words, edits and review statistics with the extension. Standalone Studio stores its own IndexedDB library. Both support search, tags, mastery filters, manual entry, context, notes, source links, file import and export.
- Both clients support optional encrypted Drive sync with a local key, passphrase and recovery key. Migrate readable beta files in the extension. Standalone Studio uses a same-origin OAuth code + PKCE route and short-lived secure sessions. See [setup](README.md) and [security boundaries](SECURITY.md).
- Automated tests exercise simulated Google responses. Live cross-client OAuth and Drive verification remains a release task. Remaining UI work includes decks, bulk actions, expanded lexical details, accent audio and passage import.

**Phase scope**
- Build the authenticated/local-first **Words Arsenal** web app experience inside `apps/web`:
  - **Today Dashboard:** Daily goal progress ring, streak, due words count, quick "Start Daily Session" CTA, recently captured words from the extension.
  - **Words Treasure / Collection:** Full-width searchable & filterable library with tags, custom collections/decks (e.g., *Work*, *Books*, *Movies*, *Speaking*), mastery status filters, and bulk edit/export.
  - **Word Detail Drawer:** Definition, phonetics, accent audio, *real context sentence + source link*, custom notes, and expanded Datamuse lexical data (`rel_syn`, `rel_ant`, `rel_rhy`, `ml=` related words).
  - **Quick Add & Passage Importer:** Add words manually or paste an article snippet to click/save unfamiliar words directly on the web.
  - **Encrypted Sync Bridge:** Connect via Google OAuth using **Drive `appDataFolder` (`gloss-sync.json`)** wrapped in optional **AES-256-GCM E2EE envelope** so words captured in the extension appear automatically in the dashboard with zero plaintext stored remotely (plus local IndexedDB fallback & encrypted vault export/import).

**End goals / Exit criteria:**
- Save a word on any webpage or YouTube subtitle in the extension → open `apps/web` → see it synced (optionally E2EE-encrypted), organized, searchable, and editable.
- Works completely offline/local without requiring an account.
- Zero plaintext notes/context uploaded when E2EE vault lock is enabled.

---

### Phase 2 — Practice Studio: Duolingo-Style Retention & Sentence Formulation *(Implemented in development)*

**Development status (unreleased)**

- A round started from **Today** asks one to three questions plus retries. It can show a saved sentence, hide the target for typed recall and teach usage with a phrase, word form or sentence builder. Curated phrases include offline explanations. Optional writing is self-checked and ungraded. Saving a draft as context requires a separate confirmation and is offered only when the word has no saved context.
- **Focus** keeps the current exercise and hides navigation. It groups up to three distinct words, prioritizing overdue reviews before new captures. A set never adds future reviews to fill empty slots. Its recap uses the graded attempts from each word and distinguishes first tries, retries and misses. Set membership and the recap are temporary. Individual rounds use the existing encrypted practice history. When scheduled practice is complete, Today shows the next review and offers early practice.
- Per-word results come from recorded attempts in the last 100 sessions. Each skill distinguishes success on the first try, success on a retry and a miss. Later recall requires prior success and a typed first encounter on a different local study day, using the session start time. A miss followed by a retry does not count as independent later recall. Popup quizzes, lookups and flashcards do not create skill records.
- **Word history** opens from Wordbook and Progress. It groups exercises by local day and shows the latest result for each skill that day. Correct retries earn XP, and a successful later recall counts as one answer even though it demonstrates two skills. **Recent practice** highlights changes in recall on the latest practice day. Progress, session history and daily practice use the same unresolved misses from the last 10 sessions. A first-try success clears the corresponding skill. Removing and saving a word again starts a fresh timeline.
- Studio also has full-screen mixed sessions with 8–12 exercises, focused typing and sentence builder rounds, keyboard flashcards, automatic retries, progress feedback and results. The popup opens word practice, daily sessions and typing without putting saved text in a URL. Sentence builder uses a 3–18 word context or example. When none is available, it offers to save a sentence for a chosen word.
- **Progress rules.** One correct review earns 10 XP, including a successful retry, a correct popup quiz answer or a flashcard rated Hard, Good or Easy. Every 100 XP adds a level. All reviews count toward the daily goal (default 10, adjustable from 1 to 200). A lookup or review maintains the local calendar streak. Aggregate activity stores up to 14 active dates. Merges preserve the larger counters to avoid awarding XP again on restore.
- With an empty library, expand **More practice** to save *lucid* or start a practice mode with five starter words. Opening Studio alone does not write sample data.
- The shared practice engine uses saved context, examples and a limited offline set of word families and collocations. It substitutes other drills when a suitable prompt is missing. SM-2 updates after each answer and avoids repeated interval increases within a session.
- The most recent 100 daily, typing and sentence builder sessions are encrypted locally and included in encrypted backups and encrypted Drive sync. [Practice history](SECURITY.md#practice-history) documents the key and storage boundaries.

**Phase scope**
- Build a focused, full-screen **Daily Session Engine** (5–10 minute bite-sized rounds of 8–12 mixed exercises, progress bar, weak-word re-queue, end-of-session mastery summary):
  1. **Recognition Drills:** Word ↔ Meaning multiple choice (powered by shared `@gloss/core` SM-2 pool).
  2. **Context Cloze (from your real reading):** Fill in the blank using the *actual sentence* captured when you saved the word.
  3. **Active Typing Recall:** Definition/hint → type the exact word (completes the `'typing'` mode stub in `StudyMode`).
  4. **Sentence Builder (zero-AI):** Scramble/word-bank tile ordering using example and saved context sentences to build formulation muscle memory.
  5. **Phraseology & Word-Form Drills:** Collocations, common paired words, and selecting the right noun/verb/adjective/adverb form in context.
- Feed every drill result directly back into SM-2 (`srsService`).
- Keep session history & weak-word analytics encrypted in the user's vault.

**End goals / Exit criteria:**
- Users complete daily mixed sessions that force active **recall and sentence formulation** rather than passive flashcard flipping.
- Missed items automatically reappear within the same session and shorten their SM-2 interval.

---

### Phase 3 — Articulation & Speech Practice V1 *(Skipped by request — moved directly to Phase 4)*
Skipped in favor of cloud-backed phoneme-level assessment in Phase 4 (`apps/api/src/services/speechCoach.ts`).

---

### Security Audit Fixes Applied (unreleased)
- The extension validates the sender ID, exact page and top frame for privileged actions. Account and two-way sync actions work from the popup and bundled Studio. Only Studio can inspect the remote vault. The extension stores Google credentials in session storage and removes legacy persistent credentials on startup.
- Context capture preferences apply at storage time to new bookmarks and history, including quick saves. See the [security review and fixes](SECURITY.md#security-review-and-fixes) for the findings, affected code and commits.
- `packages/core/src/schema.ts` validates `sourceUrl`/`audioUrl` with `isSafeHttpUrl`, bounds string/array/SRS lengths (keeping long Unicode notes allowed), and enforces `correctReviews <= totalReviews`.
- `apps/web/server/driveApi.ts` uses bounded LRU eviction for its in-memory rate limiter (no global 5,000-entry lockout), validates integer `content-length`, and returns `413` on oversized uploads.
- Added strict CSP/HSTS/security headers in `apps/landing/vercel.json`, deleted stale `apps/landing/package-lock.json`, and expanded `scripts/check-security.mjs` to scan `apps/landing/{src,dist}`, `apps/web/{api,server}`, and `apps/api/src`.

### Phase 4 — Secure Backend: Own DB, Phraseology AI, Sentence Coach & Phoneme Scoring *(Current Phase — Foundation Implemented)*
**Development status (unreleased)**

- **`apps/api` (`@gloss/api`)** added as a standalone Node/TypeScript service (zero client secret exposure):
  - **PostgreSQL 15+ schema with FORCE RLS** ([apps/api/sql/001_init.sql](apps/api/sql/001_init.sql)): `users`, `sessions`, `account_libraries`, `vaults`, `vault_records` (optimistic `version` locking, E2EE ciphertext rows), `dictionary_cache`, `usage_quotas`, and `rate_limits`.
  - **PostgreSQL runtime.** `DATABASE_URL` connects through `pg`. Startup checks row security on all six user-owned tables. Transactions scope login to a verified Google subject, session resolution to a token hash, and account data to the resolved tenant. Memory storage is restricted to unit tests.
  - **OAuth 2.0 PKCE + revocable DB sessions** (`/v1/auth/*`, SHA-256 hashed tokens, `__Host-` `HttpOnly` cookies or Bearer token for extension clients).
  - **E2EE vault header & delta sync API** (`/v1/vault`, `/v1/records`, `/v1/records/:recordId` returning `409 Conflict` on stale versions).
  - **Cached dictionary & lexical proxy** (`/v1/dictionary/:word`, `/v1/dictionary/:word/lexical` adding Datamuse `rel_syn`/`rel_ant`/`rel_rhy`/`ml=` and Wikimedia `User-Agent`).
  - **AI sentence coach and phraseology enrichment** (`/v1/ai/evaluate-sentence`, `/v1/ai/enrich`) with private inputs excluded from the shared cache. **Azure AI Speech assessment** (`/v1/speech/assess`) accepts up to 30 seconds of canonical PCM16 mono 16 kHz WAV, verifies duration and charges daily quotas based on sample counts.
- Production requires explicit HTTPS API and web origins. Login and cookie writes check the request origin. Direct peers share IP limits behind a reverse proxy.
- [Local and CI checks](README.md#browser-and-database-tests) cover the API, a disposable PostgreSQL cluster with a restricted runtime account, standalone Studio, and the Chromium and Firefox extension builds. Provider responses are simulated.
- **Current account flow.** Sign in to hosted Studio, update any legacy library once, and approve the extension. Each device reads and writes encrypted versions through `/v1/library`. Existing local records require a confirmed import. Offline saves fail visibly.
- Remaining release work includes deploying the service, adding informed opt-in and updated privacy disclosures, verifying provider retention settings and running live Google, model and speech checks. Standalone Studio still uses `/api/drive`. Extension lookups continue to go directly to dictionary services.

**What we are planning to do:**
- Deploy a thin, hardened serverless backend (e.g., Vercel Functions / Next.js API routes or Supabase Edge Functions):
  - **PKCE OAuth + `HttpOnly` Sessions + Postgres with RLS** (with one-click migration/import from Drive `gloss-sync.json`, preserving optional client-side E2EE for personal fields).
  - **Cached Dictionary & Enrichment Proxy:** Server-side caching across Free Dictionary + Wiktionary (proper `User-Agent` header) + Datamuse (keyed if required) to prevent `429` throttling and speed up lookups globally.
  - **Phraseology & Word Enrichment (cached once per word):** Structured JSON output providing collocations, idioms/phraseology, register (formal vs. casual), word family, CEFR level, and everyday speaking prompts.
  - **AI Sentence Formulation Evaluator:** User writes or speaks an original sentence using their saved word → instant structured feedback: correct usage check, grammar/naturalness score, one native rewrite, and concise coaching note (zero-retention, no training).
  - **Phoneme-Level Articulation Coaching:** Integrate **Azure AI Speech Pronunciation Assessment** (multi-language, phoneme + fluency + completeness + prosody JSON) or **Speechace** (English coaching UX) via ephemeral server-side audio processing (buffers discarded immediately after scoring).
  - Apply rate limiting, upload size caps, strict Zod validation, CORS allow-lists, and per-user cost quotas on all AI/speech endpoints.

**End goals / Exit criteria:**
- Users receive real feedback on **original sentences they create** and **phoneme-level articulation/stress feedback** on any desktop or mobile browser.
- All third-party API keys stay strictly server-side, raw voice audio is never persisted on the server, and per-user costs are bounded by quotas.

---

### Phase 5 — PWA, Passkey Security & Public Launch Polish
**What we are planning to do:**
- Package `apps/web` as an installable **PWA** with offline study deck caching & encrypted background sync queue.
- Add optional **WebAuthn passkey / PRF** vault unlock and security audit / penetration checklist (CSRF, XSS, CSP, RLS, E2EE key lifecycle, recovery flow).
- Update `apps/landing` marketing copy & CTAs once Phases 1–4 ship (and replace beta GitHub install links with Chrome Web Store & Firefox Add-ons listings).
- Optional daily gentle review reminders (explicit opt-in only).

**End goals / Exit criteria:**
- Smooth cross-device loop: capture on desktop browser → practice formulation & speech on desktop or phone PWA → everything encrypted, fast, and reliable.

---

## 7. Landing Site Notes (`apps/landing`)

- **Framework**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + `lucide-react` v1.23 (shared root `node_modules`).
- **Vercel config**: `apps/landing/.vercel/project.json` preserved (set Vercel Root Directory to `apps/landing`).
- **Design & motion**: Local Figtree font, white background, near-black text, blue accent (`#2563eb`), `useScene.ts` CSS variables (`--arrival`, `--progress`) with reduced-motion / narrow-window unpinned fallback.
- **Components**: `App.tsx`, `Header.tsx`, `Hero.tsx`, `FloatingCard.tsx`, `Subtitles.tsx`, `Study.tsx`, `Install.tsx`, `Info.tsx`, data in `src/data/*`.
- **Release notes**: Keep privacy dialog & Limited Use disclosure aligned with root `PRIVACY.md`. Update beta GitHub install buttons when store listings go live.
