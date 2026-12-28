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
│   ├── account/     # Shared account client and account encryption
│   ├── core/        # @gloss/core      — Dictionary, SM-2, practice, validation, Drive and encryption
│   └── backup-ui/   # @gloss/backup-ui — Shared React backup and recovery controls
├── CONTEXT.md       # Full vision, API flow map, security/E2EE architecture & phase roadmap
└── PRIVACY.md       # Privacy policy & Google API Limited Use disclosure
```

## Application stack

Gloss uses npm workspaces, React 19, TypeScript 6, Vite 8, Tailwind CSS 4 and Lucide. The Chrome and Firefox extensions use Manifest V3. Shared TypeScript modules handle SM-2 scheduling, practice, Zod validation and Web Crypto encryption.

- **The released beta** is the browser extension. The Studio features below are available in development builds.
- **Studio and the extension** use the [Node API](apps/api/README.md) and PostgreSQL 15+. The landing site describes the released beta.

## Where words and progress live

PostgreSQL is the source of truth for accounts and sessions. The clients encrypt words, sources, notes, practice history, review schedules, XP counters, streaks, goals, lookup history and preferences in a versioned account library. Each save needs confirmation from the API. If another device changed the library, reload before retrying. The browser never queues an offline copy. Studio refreshes on focus and every 30 seconds outside active exercises and dialogs.

## Try Gloss Studio locally

On Linux with Node.js 24+, npm and PostgreSQL 15+ server tools installed, run the following from the repository root as a regular user.

```sh
npm ci
npm run dev
```

Open [Studio](http://localhost:5173) and choose **Continue with local account**. Create a passphrase and save the recovery key. The development launcher runs Vite, a loopback API on 8787 and a private socket-only PostgreSQL cluster under `$XDG_STATE_HOME/gloss-studio` (default `~/.local/state/gloss-studio`). Ctrl+C stops the services and preserves this database. It ignores `DATABASE_URL`. This single-user development account is accessible to local processes. Only run it on a trusted workstation. The deployable API has no local login route.

If Vite is already running on localhost port 5173, run `npm run dev:local-api` in another terminal. Running only `dev:web` requires an API at 127.0.0.1 port 8787. For live Google sign-in and hosted accounts, use the [API setup](apps/api/README.md#postgresql-setup).

For local Chromium, run `npm run build:local` and load `apps/extension/dist` unpacked. The Linux launcher allows the exact ID for that path. Use the local account for the following steps.

### Use captured words in Studio

1. Sign in on the hosted Studio website and unlock your account. Choose **Account → Link extension**.
2. Open Studio from the configured extension. Paste the single-use code within two minutes and unlock the same wordbook. Repeat after restarting the browser.
3. Save a word on a page and return to hosted Studio. Each device needs its own session. The website asks you to unlock again after a reload.
4. For an older installation, use **Account → Import previous browser data** on the original origin or in the original extension profile. Check the account and count before confirming. The old copy remains intact. You can also restore an encrypted backup.

### Today, Wordbook and Progress

**Daily recall** is a short typing game on Today. Type in the letter tiles on Today or choose **Play now** for a full-screen round of up to three saved words. If the wordbook is empty, **Save 3 starter words and play** adds a small set with your permission. Tap a letter to replace it, ask for the first letter, or press Enter to check. Pip reacts to each attempt. A missed word returns once for a retry. Each distinct word correctly typed today earns one star, including recalls in regular lessons. XP follows the usual scoring rules. Return to Today to resume or see tomorrow’s challenge.

**Today** shows how many words are ready and lists your recent captures with their sentences. **Start practice** opens the oldest due review first, followed by new words. You can also choose a particular word. Scheduled words stay off the list so you can try to recall them without a hint.

In an empty wordbook, **Add word** asks for a word and definition. You can include the sentence you read it in, or expand **Part of speech, tags and notes** for more details. For examples, choose **More practice → Save and practice lucid** or **Add all five**. Opening Studio alone leaves your wordbook untouched.

1. Match the meaning, recall the word with the answer hidden, and try a phrase, word form or sentence when one is available. A due review starts with recall. Common phrases include short explanations after you answer.
2. Choose **Write your own** to compare a sentence with an example or definition. You decide whether the meaning fits. This self-check earns no XP. If there’s no saved context, **Practice my sentence** lets you review the draft. **Save and practice** stores it as wordbook context and starts Sentence builder.
3. Return on a later day to try the word from memory. **Remember it later** requires a previous success and a correct typed answer on the first recorded attempt for that word on a different local day.

During practice, choose **Focus** to hide navigation and practice up to three words. The set keeps your current exercise, then takes due reviews before new words. **Exit focus** or Escape returns to the exercise with your current answer or writing draft intact. The extension’s **Practice word** shortcut opens Focus directly.

**See recap** shows each word, first-try results, retries and XP. Each answer already counts when you submit it. The recap adds no extra points. Once you’ve finished your scheduled words, Today shows the next review time and the words you practiced today. Choose **Practice early** for an extra review.

**Wordbook** opens as a set of study cards. Switch to **List view** to scan a larger collection. Both views keep your current search, tag and filters and show definitions and results for the skills you’ve tried. A check means you got it on the first try, a circular arrow means you got it on a retry, and a cross marks a miss. Choose **Need recall** to find words you haven’t practiced from memory and words you missed on your most recent first try. Use the arrow to practice a word, or the clock icon to open **Word history**. The timeline shows your latest result for each skill that day, the number of correct answers, XP and the next review. Opening it leaves your schedule and scores unchanged.

**Progress** shows your current streak, daily goal and level. Select **7 days** or **14 days** and choose a date to see its review count and recorded word exercises. Open a word to see its history. **All time** shows lifetime XP, lookups, reviews and accuracy. **Word skills** shows which words you remembered on the first try. Expand **Recent practice** to see what changed. For example, if you needed a retry yesterday and remembered the word on your first try today, you’ll see that change here. Use **View word history** to compare days. Expand a skill to see the words you got right on the first try, then select a word to practice it.

Skill results and per-word XP come from up to 100 recorded Studio sessions, including unfinished rounds. Flashcards and popup quizzes contribute to review totals and XP separately. **Words to revisit** looks at misses in the last 10 sessions. A correct retry earns XP. When you next get that skill right on the first try, it drops off the list.

| Activity | Daily reviews | XP | Counts toward streak |
| --- | ---: | ---: | --- |
| Look up a word | 0 | 0 | Yes |
| Answer correctly, including a retry, or rate a card Hard, Good or Easy | 1 | 10 | Yes |
| Miss, reveal the answer in a graded exercise or rate a card Again | 1 | 0 | Yes |

Each 100 XP earns a level, starting at level 1. XP comes from the existing correct-review count. The default goal is 10 reviews. Use the arrow beside **Daily goal** or **Edit** on Progress. Choose a pace or adjust the number from 1 to 200. The ring previews how many of today’s reviews count toward that target. Changing the target leaves your streak and XP intact. A local calendar day with no activity breaks the streak. Re-importing a backup does not award extra XP. When merging independent offline copies, Gloss keeps the higher counter for each total, so overlapping work on separate devices can be undercounted.

### Practice with your wordbook

Open **Flashcards** or **Sentence builder** directly on Today. With an empty wordbook, either button adds five starter words and starts the activity. Expand **More practice** for Typing recall, the daily session and the word of the day. For the reasoning behind the lesson and progress displays, see the [learning design notes](LEARNING.md).

Choose **More practice → Start daily session** in Studio or **Daily session** from the extension’s study tab. Each session starts with eight exercises, prioritizing due words and recent trouble spots. Exercises use saved definitions, reading context, examples and a small offline collection of word families and common pairings. When a sentence or a word family is unavailable, Studio substitutes another exercise.

- Select an answer or press its number. For typing and fill-in-the-blank exercises, enter the saved word or phrase. Capitalization, extra spaces and straight or curly apostrophes are interchangeable.
- In **Sentence builder**, choose tiles to reconstruct the original sentence. If none of your words have a suitable sentence, choose a word, write a 3–18 word sentence that includes it and select **Save and practice**. Select a placed tile to return it to the bank, use **Undo** to remove the last tile, or **Start over** to clear the line.
- **Check answer** saves the result. **I don’t know** counts as a miss. Each first miss gets one retry, with a maximum of 12 exercises per session. Further misses stay due for a short SM-2 review. Every answer updates the daily total. An immediate retry cannot advance a word by multiple review intervals.
- **Typing recall** offers a focused round of up to eight distinct words plus retries. **History** shows partial and completed sessions, first-attempt misses and a way to practice just the missed words.
- In **Flashcards**, tap a card or press Space to flip it. Use the rating buttons or 1–4 to schedule the next review. Flipping alone earns no XP. The end of the deck shows your rating breakdown. Popup quizzes and flashcards update the same counters as bundled Studio. A correct early review leaves the next due date in place. A miss schedules a review in 10 minutes.
- Studio keeps up to 100 sessions inside the encrypted account library and includes them in encrypted backups. [Review the storage and recovery details](SECURITY.md#practice-history) before clearing browser data.

### Deploying Studio

Serve Studio and proxy `/v1/*` to the API on the same HTTPS origin. Configure the exact installed extension origins on the server. Set `GLOSS_STUDIO_ORIGIN` to the public HTTPS Studio origin without a trailing slash and run `npm run build:production`. This builds Studio, both extensions and the landing site and runs the artifact checks. The standalone static files alone cannot provide account access. A build with no configured extension origin cannot link to an account. See [deployment checks](SECURITY.md#before-release).

## Development

```bash
npm ci

# Run apps individually
npm run dev:api          # Requires DATABASE_URL and API configuration
npm run dev:extension
npm run dev:landing
npm run dev:web
npm run start:api

# Verify everything
npm run typecheck        # core, api, extension, landing, web and E2E tests
npm run lint
npm test                 # api, extension, web, core

# Individual builds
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
npm run build:test-extension  # Legacy fixture build for these two regression suites
npm run test:extension   # Load the Chromium build in a disposable browser profile
npm run test:firefox     # Requires a recent Firefox executable named firefox on PATH
npm run test:postgres    # Private PostgreSQL security suite
npm run test:account     # Rebuild and test the real account path through PostgreSQL
```

The Studio regression build uses its own dist-regression directory. The extension and account tests overwrite dist directories. Never distribute them. The older Studio and extension regression suites explicitly enable the beta storage path with `GLOSS_OFFLINE_TEST=1`. The separate account test uses PostgreSQL and two browser profiles with external Google and dictionary fixtures. Run a fresh production build before packaging. Chromium exercises page selection, popup controls, messaging, accessibility, account storage and shared progress. Firefox uses WebDriver BiDi and a temporary copy of the add-on to verify practice history, legacy Drive migration, automatic uploads and locking. The PostgreSQL suite creates a temporary socket-only cluster and runs the API under a restricted database role. It ignores `DATABASE_URL`. See the [release checklist](SECURITY.md#before-release) for live checks.

See [CONTEXT.md](CONTEXT.md) for the complete product roadmap, API flow map, and security/encryption architecture.
