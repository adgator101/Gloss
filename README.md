<div align="center">
  <img src="apps/extension/public/favicon.svg" width="72" height="72" alt="Gloss icon" />
  <h1>Gloss</h1>
  <p>Save words from articles and subtitles, then practice them in the sentences where you found them.</p>
</div>

---

## Monorepo Structure

```text
├── apps/
│   ├── api/         # @gloss/api       — Phase 4 backend (Postgres+RLS schema, auth, E2EE sync, dictionary/AI/speech)
│   ├── extension/   # @gloss/extension — Chrome & Firefox MV3 browser extension (v0.0.1-beta)
│   ├── web/         # @gloss/web       — Gloss Studio, bundled and standalone
│   └── landing/     # @gloss/landing   — Public marketing website (Vercel root: apps/landing)
├── packages/
│   ├── core/        # @gloss/core      — Dictionary, SM-2, practice, validation, Drive and encryption
│   └── backup-ui/   # @gloss/backup-ui — Shared React backup and recovery controls
├── CONTEXT.md       # Full vision, API flow map, security/E2EE architecture & phase roadmap
└── PRIVACY.md       # Privacy policy & Google API Limited Use disclosure
```

## Application stack

Gloss uses npm workspaces, React 19, TypeScript 6, Vite 8, Tailwind CSS 4 and Lucide. The Chrome and Firefox extensions use Manifest V3. Shared TypeScript modules handle SM-2 scheduling, practice, Zod validation and Web Crypto encryption.

- **The released beta** is the browser extension. The Studio features below are available in development builds.
- **Studio** uses IndexedDB as a standalone app and extension storage when opened from the popup. Optional standalone Google Drive sign-in uses a same-origin Node.js route with JOSE at [`/api/drive`](apps/web/api/drive.ts).
- **The [Phase 4 API](apps/api/README.md)** is a separate Node.js service. It uses PostgreSQL 15+, row-level security, OAuth with PKCE, revocable sessions and versioned encrypted records. It also provides dictionary, sentence coaching and pronunciation endpoints. The clients do not yet call `/v1`. Phase 3 was skipped. Normal practice requires no microphone, sign-in or AI service.

## Where words and progress live

| Surface | Storage today | How a word gets there |
| --- | --- | --- |
| Extension and the Studio tab opened by the popup | Shared extension storage in that browser profile | Save a word on a page or in subtitles, then open Studio. |
| Standalone Studio | IndexedDB for the current website and browser profile | Add a word, import a backup or connect and unlock the same encrypted Drive vault. |
| Phase 4 API | PostgreSQL when configured | The API can store encrypted records. The clients still need to be connected to it. |

Signing in to the extension alone does not populate standalone Studio. See [encrypted Drive sync](#optional-encrypted-drive-sync) for the optional cross-device path in development builds.

## Try Gloss Studio locally

Use Node.js 24 or newer from the workspace root. Studio is a React and Vite SPA that runs without an account. Run `npm ci` and `npm run dev:web`, then open the localhost URL. Choose **Add word** or **Import**. To try the sample words, expand **More practice**.

### Use captured words in Studio

Run `npm run build:extension` and load `apps/extension/dist` as an unpacked Chromium extension, or run `npm run build:firefox` and load the manifest in `apps/extension/dist-firefox` as a temporary Firefox add-on. Save a word from a webpage or subtitle. Click **Studio** in the popup to open the same wordbook in a tab. Edits and reviews appear in the extension. This path works offline and requires no account.

Standalone Studio keeps a separate wordbook in this browser's IndexedDB. Use **Words → Export** in the extension and **Wordbook → Import** in Studio to transfer a released beta JSON file or a new encrypted backup. Keep each backup's recovery key separately.

### Today, Wordbook and Progress

**Today** shows how many words are ready and lists your recent captures with their sentences. **Start practice** opens the oldest due review first, followed by new words. You can also choose a particular word. Scheduled words stay off the list so you can try to recall them without a hint.

In an empty wordbook, **Add word** asks for a word and definition. You can include the sentence you read it in, or expand **Part of speech, tags and notes** for more details. For examples, choose **More practice → Save and practice lucid** or **Add all five**. Opening Studio alone leaves your wordbook untouched.

1. Match the meaning, recall the word with the answer hidden, and try a phrase, word form or sentence when one is available. A due review starts with recall. Common phrases include short explanations after you answer.
2. Choose **Write your own** to compare a sentence with an example or definition. You decide whether the meaning fits. This self-check earns no XP. If there’s no saved context, **Practice my sentence** lets you review the draft. **Save and practice** stores it as wordbook context and starts Sentence builder.
3. Return on a later day to try the word from memory. **Remember it later** requires a previous success and a correct typed answer on the first recorded attempt for that word on a different local day.

During practice, choose **Focus** to hide navigation and practice up to three words. The set keeps your current exercise, then takes due reviews before new words. **Exit focus** or Escape returns to the exercise with your current answer or writing draft intact. The extension’s **Practice word** shortcut opens Focus directly.

**See recap** shows each word, first-try results, retries and XP. Each answer already counts when you submit it. The recap adds no extra points. Once you’ve finished your scheduled words, Today shows the next review time and the words you practiced today. Choose **Practice early** for an extra review.

**Wordbook** shows definitions and results for the skills you’ve tried. A check means you got it on the first try, a circular arrow means you got it on a retry, and a cross marks a miss. Choose **Need recall** to find words you haven’t practiced from memory and words you missed on your most recent first try. Use the arrow to practice a word, or the clock icon to open **Word history**. The timeline shows your latest result for each skill that day, the number of correct answers, XP and the next review. Opening it leaves your schedule and scores unchanged.

**Progress** shows your next review, recent practice, daily goal, streak and how many more correct answers will take you to the next level. For example, if you needed a retry yesterday and remembered the word on your first try today, you’ll see that change here. Use **View word history** to compare days. Expand a skill to see the words you got right on the first try, then select a word to practice it.

Skill results and per-word XP come from up to 100 recorded Studio sessions, including unfinished rounds. Flashcards and popup quizzes contribute to review totals and XP separately. **Words to revisit** looks at misses in the last 10 sessions. A correct retry earns XP. When you next get that skill right on the first try, it drops off the list.

| Activity | Daily reviews | XP | Counts toward streak |
| --- | ---: | ---: | --- |
| Look up a word | 0 | 0 | Yes |
| Answer correctly, including a retry, or rate a card Hard, Good or Easy | 1 | 10 | Yes |
| Miss, reveal the answer in a graded exercise or rate a card Again | 1 | 0 | Yes |

Each 100 XP earns a level, starting at level 1. XP comes from the existing correct-review count. The default goal is 10 reviews. Change it to 1–200 with the pencil beside **Daily goal**. A local calendar day with no activity breaks the streak. Re-importing a backup does not award extra XP. When merging independent offline copies, Gloss keeps the higher counter for each total, so overlapping work on separate devices can be undercounted.

### Practice with your wordbook

Expand **More practice** on Today for Flashcards, Typing recall, Sentence builder and the word of the day. For the reasoning behind the lesson and progress displays, see the [learning design notes](LEARNING.md).

Choose **More practice → Start daily session** in Studio or **Daily session** from the extension’s study tab. Each session starts with eight exercises, prioritizing due words and recent trouble spots. Exercises use saved definitions, reading context, examples and a small offline collection of word families and common pairings. When a sentence or a word family is unavailable, Studio substitutes another exercise.

- Select an answer or press its number. For typing and fill-in-the-blank exercises, enter the saved word or phrase. Capitalization, extra spaces and straight or curly apostrophes are interchangeable.
- In **Sentence builder**, choose tiles to reconstruct the original sentence. If none of your words have a suitable sentence, choose a word, write a 3–18 word sentence that includes it and select **Save and practice**. Select a placed tile to return it to the bank. **Start over** clears the line.
- **Check answer** saves the result. **I don’t know** counts as a miss. Each first miss gets one retry, with a maximum of 12 exercises per session. Further misses stay due for a short SM-2 review. Every answer updates the daily total. An immediate retry cannot advance a word by multiple review intervals.
- **Typing recall** offers a focused round of up to eight distinct words plus retries. **History** shows partial and completed sessions, first-attempt misses and a way to practice just the missed words.
- In **Flashcards**, press Space to reveal a card and 1–4 to rate it. Popup quizzes and flashcards update the same counters as bundled Studio. A correct early review leaves the next due date in place. A miss schedules a review in 10 minutes.
- Studio keeps the last 100 sessions encrypted locally and includes them in encrypted backups and encrypted Drive sync. [Review the storage and recovery details](SECURITY.md#practice-history) before clearing browser data.

### Optional encrypted Drive sync

1. Back up your wordbook first. Update the extension on all devices and turn off **Auto-sync** during setup. Older builds can still write readable data.
2. Open the bundled Studio and choose **Drive sync → Sign in with Google → Set up encrypted sync**. The extension uses its own OAuth configuration. See [the extension example](apps/extension/.env.example).
3. Choose a unique passphrase of at least 12 characters, save the recovery key separately and choose **Enable encrypted sync**. If you already have a beta Drive file, the extension merges both copies before replacing the current file. Previous revisions may remain readable.
4. Enable **Auto-sync** in extension settings if desired. On other devices, sign in with the same account and unlock the existing vault with either credential. **Lock sync** removes the local sync key and pauses transfers. Local words remain available. Use a separate browser profile for a different Google account.

The development extension keeps Google credentials in session storage. Sign in again after a browser restart. Standalone Studio can also start a new vault or unlock one. It sends encrypted wordbooks only. Migrate any existing readable Drive file from the extension first. Standalone sync runs while Studio is open, signed in and unlocked. Use **Sync now** to check for updates immediately. See [security and privacy boundaries](SECURITY.md) for limits and recovery.

### Configure Google sign-in for standalone Studio

This is optional. Serving only `apps/web/dist` supports local work and file transfer. For sign-in, run the Vite dev or preview server, or serve [the Node handler](apps/web/api/drive.ts) at `/api/drive` on the same origin.

- Enable Drive API and configure a [Google web OAuth client](https://developers.google.com/identity/protocols/oauth2/web-server) in the same Cloud project as the extension. Request `openid`, `email` and [Drive app data](https://developers.google.com/workspace/drive/api/guides/appdata). Allow test accounts if the project is in testing.
- Register the exact callback, such as `http://localhost:5173/api/drive` for development or `https://studio.example.org/api/drive` for deployment. The web client and extension have separate redirect URIs.
- Copy [apps/web/.env.example](apps/web/.env.example) to `apps/web/.env.local` and set `GLOSS_ORIGIN` to the exact origin without a trailing slash. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and a random 32-byte base64url `GLOSS_SESSION_KEY` on the server. The example contains a key generation command. Keep these values out of `VITE_*` variables. Restart Vite and open the configured origin.

## Development

```bash
npm ci

# Run apps individually
npm run dev:api          # Phase 4 API (set GLOSS_ALLOW_MEMORY_STORE=1 for local dev without Postgres)
npm run dev:extension
npm run dev:landing
npm run dev:web
npm run start:api

# Verify everything
npm run typecheck        # core, api, extension, landing, web and E2E tests
npm run lint
npm test                 # api, extension, web, core

# Production builds
npm run build            # extension (Chromium) + landing + web
npm run build:extension  # Chromium -> apps/extension/dist
npm run build:firefox    # Firefox  -> apps/extension/dist-firefox
npm run build:landing    # Static   -> apps/landing/dist
npm run build:web        # Static   -> apps/web/dist
npm run check:security   # After Studio and both extension builds
npm audit --audit-level=high
```

### Browser and database tests

Run these from the repository root. Use Node.js 24+ and build both extensions before their browser tests.

```bash
npx playwright install chromium
npm run test:e2e         # Build Studio, serve it on port 4397 and run Playwright + axe
npm run build:firefox    # Also builds the unpacked Chromium extension and bundled Studio
npm run test:extension   # Load the Chromium build in a disposable browser profile
npm run test:firefox     # Requires a recent Firefox executable named firefox on PATH
npm run test:postgres    # Linux, non-root, PostgreSQL 15+ server tools and pg_config
```

The tests simulate provider responses. Chromium exercises page selection, popup controls, messaging, accessibility, account storage and shared progress. Firefox uses WebDriver BiDi and a temporary copy of the add-on to verify practice history, legacy Drive migration, automatic uploads and locking. The PostgreSQL suite creates a temporary socket-only cluster and runs the API under a restricted database role. It ignores `DATABASE_URL`. See the [release checklist](SECURITY.md#before-release) for live checks.

See [CONTEXT.md](CONTEXT.md) for the complete product roadmap, API flow map, and security/encryption architecture.
