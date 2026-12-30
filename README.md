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
│   ├── web/         # @gloss/web       — The Gloss app, bundled and standalone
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

- **The released beta** is the browser extension. The app features below are available in development builds.
- **The app and the extension** use the [Node API](apps/api/README.md) and PostgreSQL 15+. The landing site describes the released beta.

## Where words and progress live

PostgreSQL is the source of truth for accounts and sessions. The clients encrypt words, sources, notes, practice history, review schedules, XP counters, streaks, goals, lookup history and preferences in a versioned account library. Each save needs confirmation from the API. If another device changed the library, reload before retrying. The browser never queues an offline copy. The app refreshes on focus and every 30 seconds outside active exercises and dialogs.

<a id="try-gloss-studio-locally"></a>

## Try Gloss locally

On Linux with Node.js 24+, npm and PostgreSQL 15+ server tools installed, run the following from the repository root as a regular user.

```sh
npm ci
npm run dev
```

Open [Gloss](http://localhost:5173) and choose **Continue with local account**. Create a passphrase and save the recovery key. The development launcher runs Vite, a loopback API on 8787 and a private socket-only PostgreSQL cluster under `$XDG_STATE_HOME/gloss-studio` (default `~/.local/state/gloss-studio`). Ctrl+C stops the services and preserves this database. It ignores `DATABASE_URL`. This single-user development account is accessible to local processes. Only run it on a trusted workstation. The deployable API has no local login route.

If Vite is already running on localhost port 5173, run `npm run dev:local-api` in another terminal. Running only `dev:web` requires an API at 127.0.0.1 port 8787. For live Google sign-in and hosted accounts, use the [API setup](apps/api/README.md#postgresql-setup).

For local Chromium, run `npm run build:local` and load `apps/extension/dist` unpacked. The Linux launcher allows the exact ID for that path. Use the local account for the following steps.

<a id="use-captured-words-in-studio"></a>

### Use captured words in Gloss

1. Load the extension built for this computer and open its popup. A local build links itself to the local account, so it only asks for your passphrase. On the hosted website, choose **Account → Link extension** instead and paste the single-use code into the popup within two minutes.
2. Unlock again after restarting the browser. The extension has its own encrypted session, because browsers keep extensions and websites apart and Gloss never stores your passphrase.
3. Select a word on a page and choose Pip. Pick the meaning that fits and choose **Save word**. Gloss keeps the sentence you selected it in, and a YouTube link keeps its video and time. If Gloss is locked, choose **Unlock to save**. The save finishes when you return to the tab.
4. For an older installation, use **Account → Import previous browser data** on the original origin or in the original extension profile. Check the account and count before confirming. The old copy remains intact. You can also restore an encrypted backup.

### Today, Wordbook and Progress

**Daily recall** is a short typing game on Today. Type in the letter tiles on Today or choose **Play now** for a full-screen round of up to three saved words. If the wordbook is empty, **Save 3 starter words and play** adds a small set with your permission. Tap a letter to replace it, ask for the first letter, or press Enter to check. Pip reacts to each attempt. A missed word returns once for a retry. Each distinct word correctly typed today earns one star, including recalls in regular lessons. XP follows the usual scoring rules. Return to Today to resume or see tomorrow’s challenge.

**Today** has four parts. The first says how many words are ready and starts the oldest due review, followed by new words. The others show your level, **Daily recall** and the games. Books with their pages turned outward stand for due words, so you can try to recall them without a hint. Recent words that are safe to show are listed below.

In an empty wordbook, **Add word** asks for a word and definition. You can include the sentence you read it in, or expand **Part of speech, tags and notes** for more details. For examples, choose **More practice → Save and practice lucid** or **Add all five**. Opening Studio alone leaves your wordbook untouched.

1. Match the meaning, recall the word with the answer hidden, and try a phrase, word form or sentence when one is available. A due review starts with recall. Common phrases include short explanations after you answer.
2. Choose **Write your own** to compare a sentence with an example or definition. You decide whether the meaning fits. This self-check earns no XP. If there’s no saved context, **Practice my sentence** lets you review the draft. **Save and practice** stores it as wordbook context and starts Sentence builder.
3. Return on a later day to try the word from memory. **Remember it later** requires a previous success and a correct typed answer on the first recorded attempt for that word on a different local day.

During practice, choose **Focus** to hide navigation and practice up to three words. The set keeps your current exercise, then takes due reviews before new words. **Exit focus** or Escape returns to the exercise with your current answer or writing draft intact. The extension’s **Practice word** shortcut opens Focus directly.

**See recap** shows each word, first-try results, retries and XP. Each answer already counts when you submit it. The recap adds no extra points. Once you’ve finished your scheduled words, Today shows the next review time and the words you practiced today. Choose **Practice early** for an extra review.

**Wordbook** opens as stacks of books, one for each word. A longer book should stay in memory longer, a thicker one has had more practice, and the colour shows its part of speech. Small collections also show each meaning. **Shelf view** stands the books up, and **Card view** and **List view** show definitions and skill results. Every view keeps your search, tag, filter and sort order. Beside your words, Gloss shows one of them in its sentence and suggests three new ones a day. Open a word for its meaning, estimated memory curve, practice days and a link back to the sentence or video where you found it. Opening it leaves your schedule and scores unchanged. Choose **Need recall** to find words you haven’t practiced from memory and words you missed on your most recent first try.

**Progress** opens with your week, or last week until you practice again. **Save as a picture** draws it on your device with your words and totals, and no sentences, notes or sources. Below it are a calendar of up to a year, an estimate of which words are fading, reviews due in the next two weeks, how your collection grew, where you found your words, personal bests, word skills and ranks. Choose a day to see its reviews, accuracy, XP, time and words.

Skill results and per-word history come from up to 250 recorded sessions, including unfinished rounds. Daily totals go back 371 days. Flashcards appear in a word’s review count and memory curve, but never as a tested skill. **Words to revisit** looks at misses in the last 10 sessions. When you next get that skill right on the first try, it drops off the list. Memory percentages are estimates based on your review dates and intervals.

| Activity | Daily reviews | XP | Counts toward streak |
| --- | ---: | ---: | --- |
| Look up a word | 0 | 0 | Yes |
| Type a word or build a sentence from memory | 1 | 15 | Yes |
| Choose the right answer, or type it after a hint | 1 | 10 | Yes |
| Match a pair, rate a flashcard or fix a miss on the retry | 1 | 5 | Yes |
| Repeat an exercise you already got right today, before it is due | 1 | 3 | Yes |
| Miss a question | 1 | 0 | Yes |

Bonuses reward remembering. A first-try answer earns 5, 10, 20 or 30 more after at least 1, 7, 21 or 60 days without the word. Each answer from the third in a row adds 3, a round of five or more without a miss adds 15, and reaching the daily goal adds 20 once a day. Flashcards earn the same for every rating, so choose **Again** whenever it’s true.

Level 2 takes 100 XP and every later level takes 25 more than the one before. Libraries from before this change keep 10 XP for each correct answer. Eight ranks, from Explorer to Lexicographer, each give Pip something to wear. The default goal is 10 reviews. Use the pencil on Today or Progress to choose from 1 to 200. Changing the target leaves your streak and XP intact. A local calendar day with no activity breaks the streak. Re-importing a backup does not award extra XP. When merging independent offline copies, Gloss keeps the higher counter for each total, so overlapping work on separate devices can be undercounted.

### The extension popup

The popup looks up words, shows how many are ready and starts practice. Its settings cover lookup, subtitles, theme, text size and accent. Practice, progress, editing, backups and the daily goal are in the full app, which **Open Gloss** opens.

### Practice with your wordbook

Open **Sentence builder**, **Match**, **Flashcards** or **Typing recall** directly on Today. With an empty wordbook, each adds five starter words and starts. Expand **More practice** for the daily session. For the reasoning behind the lesson and progress displays, see the [learning design notes](LEARNING.md).

Choose **More practice → Start daily session** on Today. Each session starts with eight exercises, prioritizing due words and recent trouble spots. Exercises use saved definitions, reading context, examples and a small offline collection of word families and common pairings. When a sentence or a word family is unavailable, Studio substitutes another exercise.

- Select an answer or press its number. For typing and fill-in-the-blank exercises, enter the saved word or phrase. Capitalization, extra spaces and straight or curly apostrophes are interchangeable.
- In **Sentence builder**, tap or drag tiles into place, or type the first letter of a word. Arrow keys move a placed tile and Backspace takes back the last one. After checking, every tile shows whether it was in the right order. A sentence you’ve built before comes back with two tiles that don’t belong. If none of your words have a suitable sentence, choose a word, write a 3–18 word sentence that includes it and select **Save and practice**.
- In **Match**, pair up to six words with their meanings. The clock starts with your first tap. Full rounds of six count for your best time.
- **Check answer** saves the result. **I don’t know** counts as a miss. Each first miss gets one retry, with a maximum of 12 exercises per session. Further misses stay due for a short SM-2 review. Every answer updates the daily total. An immediate retry cannot advance a word by multiple review intervals.
- **Typing recall** offers a focused round of up to eight distinct words plus retries. **History** shows partial and completed sessions, first-attempt misses and a way to practice just the missed words.
- In **Flashcards**, tap a card or press Space to flip it. Rate it with the buttons, 1–4, or by dragging it right for Good and left for Again. Flipping alone earns no XP. A correct early review leaves the next due date in place. A miss schedules a review in 10 minutes.
- Practice sounds are made on your device. The speaker button in any game turns them off for your account.
- Gloss keeps up to 250 sessions inside the encrypted account library and includes them in encrypted backups. [Review the storage and recovery details](SECURITY.md#practice-history) before clearing browser data.

### Deploying Gloss

Serve the app and proxy `/v1/*` to the API on the same HTTPS origin. Configure the exact installed extension origins on the server. Set `GLOSS_STUDIO_ORIGIN` to the public HTTPS app origin without a trailing slash and run `npm run build:production`. This builds Studio, both extensions and the landing site and runs the artifact checks. The standalone static files alone cannot provide account access. A build with no configured extension origin cannot link to an account. See [deployment checks](SECURITY.md#before-release).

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
npm run check:security   # After the app and both extension builds
npm audit --audit-level=high
```

### Browser and database tests

Run these from the repository root. Use Node.js 24+ and build both extensions before their browser tests.

```bash
npx playwright install chromium
npm run test:e2e         # Build the app, serve it on port 4397 and run Playwright + axe
npm run build:test-extension  # Legacy fixture build for these two regression suites
npm run test:extension   # Load the Chromium build in a disposable browser profile
npm run test:firefox     # Requires a recent Firefox executable named firefox on PATH
npm run test:postgres    # Private PostgreSQL security suite
npm run test:account     # Rebuild and test the real account path through PostgreSQL
```

The app regression build uses its own dist-regression directory. The extension and account tests overwrite dist directories. Never distribute them. The older app and extension regression suites explicitly enable the beta storage path with `GLOSS_OFFLINE_TEST=1`. The separate account test uses PostgreSQL and two browser profiles with external Google and dictionary fixtures. Run a fresh production build before packaging. Chromium exercises page selection, popup controls, messaging, accessibility, account storage and shared progress. Firefox uses WebDriver BiDi and a temporary copy of the add-on to verify practice history, legacy Drive migration, automatic uploads and locking. The PostgreSQL suite creates a temporary socket-only cluster and runs the API under a restricted database role. It ignores `DATABASE_URL`. See the [release checklist](SECURITY.md#before-release) for live checks.

See [CONTEXT.md](CONTEXT.md) for the complete product roadmap, API flow map, and security/encryption architecture.
