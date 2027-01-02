<div align="center">
  <img src="apps/extension/public/favicon.svg" width="72" height="72" alt="Gloss icon" />
  <h1>Gloss</h1>
  <p>Save words from articles and subtitles, then practice them in the sentences where you found them.</p>
</div>

---

## Monorepo Structure

```text
├── apps/
│   ├── api/         # @gloss/api       — Phase 4 backend (Postgres+RLS schema, auth, encrypted sync, dictionary/AI/speech)
│   ├── extension/   # @gloss/extension — Chrome & Firefox MV3 browser extension (v0.0.1-beta)
│   ├── web/         # @gloss/web       — The Gloss app, bundled and standalone
│   └── landing/     # @gloss/landing   — Public marketing website (Vercel root: apps/landing)
├── packages/
│   ├── account/     # Shared account client and account encryption
│   ├── core/        # @gloss/core      — Dictionary, SM-2, practice, validation, Drive and encryption
│   └── backup-ui/   # @gloss/backup-ui — Shared React backup and recovery controls
├── CONTEXT.md       # Full vision, API flow map, security architecture & phase roadmap
└── PRIVACY.md       # Privacy policy & Google API Limited Use disclosure
```

The [architecture guide](docs/architecture.md) maps Studio and extension responsibilities to source files and lists the next refactors and their regression tests.

## Application stack

Gloss uses npm workspaces, React 19, TypeScript 6, Vite 8, Tailwind CSS 4 and Lucide. The Chrome and Firefox extensions use Manifest V3. Shared TypeScript modules handle SM-2 scheduling, practice, Zod validation and Web Crypto encryption.

- **The released beta** is the browser extension. The app features below are available in development builds.
- **The app and the extension** use the [Node API](apps/api/README.md) and PostgreSQL 15+. The landing site describes the released beta.

## Where words and progress live

PostgreSQL is the source of truth for accounts and sessions. The clients encrypt words, sources, notes, practice history, review schedules, XP counters, streaks, goals, lookup history and preferences in a versioned account library. Each save needs confirmation from the API. If another device changed the library, reload before retrying. The browser never queues an offline copy. The app checks the account revision on focus and every 30 seconds outside active exercises and dialogs. An unchanged library needs no download of study records.

[PostgreSQL storage](apps/api/README.md#how-the-account-library-scales) separates words, practice sessions, activity days, totals, lookup history and encrypted index pages. Routine saves send only the encrypted index, changed records and removal identifiers along with the owner and revision. New devices download the current library once. Progress includes lifetime counters, up to 371 days of activity and the latest 250 practice sessions. Lookup history keeps up to 50 recent entries during capture. Only successful dictionary matches while the library is available count as lookups. Gloss does not collect a separate stream of product usage events.

**Upgrading a development checkout** requires restarting `npm run dev` to apply the new schema and reloading the rebuilt extension. Refresh open reading tabs to pick up the new selection logic. Open the website to update an older account once. Older builds cannot open a converted library.

| Where | What is there |
| --- | --- |
| PostgreSQL | Encrypted library records, accounts, sessions, optional friend profiles and shared cards, public dictionary cache |
| Extension session storage | A revocable session token and display settings, cleared when the browser closes |
| Extension IndexedDB | Wrapped, revocable hosted authorization with a non-exportable device key |
| Older installations | Words saved before accounts existed, until you import them |

The code for browser-only storage and Google Drive sync remains for that import and for regression tests. Account builds never save words that way. The released beta still does.

<a id="try-gloss-studio-locally"></a>

## Try Gloss locally

On Linux with Node.js 24+, npm and PostgreSQL 15+ server tools installed, run the following from the repository root as a regular user.

```sh
npm ci
npm run dev
```

Open [Gloss](http://localhost:5173). For Google sign-in register `http://localhost:5173/v1/auth/google/callback` and set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and a separate random 32-byte base64url `GLOSS_SESSION_KEY` in `apps/api/.env` before starting. Each Google identity gets its own wordbook.

For the existing workstation wordbook, run `npm run dev:login` in a second terminal. Open the private link in the intended browser and confirm. Each link works once for five minutes. Anyone with access to your operating system account can generate these links. Keep them out of logs and chats. The first upgrade signs out previously shared local sessions, including extensions.

 The development launcher runs Vite, a loopback API on 8787 and a private socket-only PostgreSQL cluster under `$XDG_STATE_HOME/gloss-studio` (default `~/.local/state/gloss-studio`). Ctrl+C stops the services and preserves this database. It ignores `DATABASE_URL`. Only run it on a trusted workstation. The deployable API has no local login route.

To run Studio and the API separately, use `npm run dev:api` and `npm run dev:web` in separate terminals. Studio proxies to 127.0.0.1 on port 8787. With no `DATABASE_URL`, the API starts the same private PostgreSQL database as `npm run dev`. If the local API is already running, the command reports that and exits. No second API process is needed.

For a configured database, follow the [API setup](apps/api/README.md#postgresql-setup). The API development command reads the shell first, then `apps/api/.env`, then the repository root `.env`. Restart after editing these files. Use `npm run dev:local-api` to force the private database independently of the configured database URL.

For local Chromium, run `npm run build:local` and load `apps/extension/dist` unpacked. The Linux launcher allows the exact ID for that path. Use the local account for the following steps.

### Signing in

Sign in with Google to open your wordbook and progress on the web. A private development build uses a local account. Gloss manages the encryption keys for synced data, so the service can read that data. Sign out when you finish on a shared computer.

**Upgrading an existing wordbook** takes one step on the website. Enter your old passphrase or recovery key and choose **Update and continue**. The browser opens the old data locally and saves it with account-managed encryption. This signs out other sessions. Reconnect your extensions after the update. If you lose both old secrets before migrating, Gloss cannot open your previous library.

**Encrypted backup** remains optional. Store the backup passphrase or recovery key separately from the downloaded file. Google sign-in cannot recover that file.

### Use captured words in Gloss

1. Open the extension popup. Choose **Connect with Gloss**, sign in on the website and approve **Connect extension**. Chrome offers a two-minute code as a fallback.
2. The hosted extension remembers its authorization for up to 30 days. Sign out or revoke it from **Account → Devices & security** on the web.
3. Select a word on a page and choose Pip. Pick the meaning that fits and choose **Save word**. Gloss keeps the sentence you selected it in, and a YouTube link keeps its video and time. When prompted, choose **Link to save** or **Open Gloss to save**. Keep the card open, finish in the new tab and return to your page. If a reply gets lost, **Try saving again** checks the wordbook and keeps an existing entry. **Remove** is a separate action.
   - In a video, hold **Alt** (**Option** on Mac) and click a caption word. The selectable copy of native captions only appears while you hold the key. Ordinary playback clicks stay with the player. The card shows the whole line. Choose another word to select the phrase between them, then **Look up**. **Replay line** plays the line again and stops at its end. It is available on YouTube and on players with standard caption tracks. With nothing selected, the lookup shortcut (Ctrl+Shift+E, or Command+Shift+E on Mac) opens the caption on screen, so you can do this from the keyboard.
   - When you look up a saved word that is due, Pip asks what it means first. Choose **Show meaning**, then **I knew it** or **I forgot**. It counts as a flashcard review. **Skip to the full definition** records nothing. Turn this off in the popup with **Let me recall words that are due**.
4. Open **Account** in the top bar to edit your display name, change your daily goal, make an encrypted backup, import a file or sign out. The popup’s **Account and backups** opens this page in the extension.
5. For an older installation, use **Account → Import previous browser data** on the original origin or in the original extension profile. Check the account and count before confirming. The old copy remains intact. You can also restore an encrypted backup.

### Friends, trophies and recap cards

![Sample daily, weekly, monthly and trophy cards rendered in Gloss](docs/studio-recaps.png)

Today offers a card when you reach your goal. At the start of a week or month it also looks for a completed recap with activity. Progress links directly to the relevant week and the trophy collection. Opening a preview keeps it on your device.

Open **Friends** to preview a day, week (starting Monday), month or all-time trophy collection. Switch to the previous period for a completed recap. Gloss prepares the illustrated 1080 × 1350 PNG as the preview opens. Save it, copy the image or open the device share sheet where supported. You can export without inviting anyone. The separate **Save picture with words** action on Progress includes up to six words.

On supported browsers, saving a PNG opens **Save As** directly. If that stalls, choose **Use browser download**. Other browsers use their standard download behavior. Canceling the picker stops the save.

**Words recalled** counts distinct correct answers from up to 250 retained sessions. Self-rated flashcards count toward reviews and XP only. A session with only ratings highlights completed reviews. A plus sign marks a minimum when more reviews are recorded than the saved attempts cover. Cards use the device’s calendar.

[Preview Friends on desktop](docs/studio-friends.png)

1. Open **Friends → Add friend**. Review the name other people will see. Gloss uses your account display name when possible and suggests a private nickname if you haven’t set a suitable name. No separate signup is required.
2. Choose **Copy invite link** and send the link to someone you know. They open it, sign in, review your name and send a request. You can accept or decline it. On a hosted site you can also enter an exact account email if the recipient has enabled **Find me by email**. Requests arrive in Gloss. No email is sent.
3. Use the paper plane beside a friend to send a recap. Select **Nudge** to remind them to practice once per 24 hours. Today shows recent activity. Open a shared card to reply or withdraw your own.
4. Under **Privacy & nudges**, pause requests or reminders, reset your invite link or unblock someone. Resetting invalidates existing links while keeping friends. Use the menu beside a request or friend to block them. When you change your account name, choose whether to update the name friends see.

**Testing locally** works in two browser sessions. Run `npm run dev:login -- friend`, open that link in a different browser profile and confirm. Open the invitation in that profile. Send the request and accept it in the first window. This second sign-in exists only on the development server. A localhost link cannot connect people on different computers.

Sending a card makes the selected summary readable to Gloss and that friend. Words, sentences and email stay off the card. The latest card replaces the previous one of its kind for that friend. Withdraw a card or remove a connection to clear it for both people. Copies saved elsewhere remain outside Gloss.

### Today, Wordbook and Progress

Select [**Compact view**](docs/studio-compact.png) on Today to bring daily recall higher on the page. **Classic view** restores the illustrated layout. Switching preserves your current guess. The tab remembers the layout across reloads when session storage is available.

**Daily recall** is a short typing game on Today. Type in the letter tiles on Today or choose **Play now** for a full-screen round of up to three saved words. If the wordbook is empty, **Save 3 starter words and play** adds a small set with your permission. Tap a letter to replace it, ask for the first letter, or press Enter to check. Pip reacts to each attempt. A missed word returns once for a retry. Each distinct word correctly typed today earns one star, including recalls in regular lessons. XP follows the usual scoring rules. Return to Today to resume or see tomorrow’s challenge.

**Today** shows your due words, daily review goal and a short Focus set of up to three words. The reading scene changes with the time of day. See your level, streak and next reward beside the review plan. Daily recall hides the answer until you try it. Choose a game for extra practice.

If a flashcard rating cannot be confirmed, keep the deck open and choose **Retry save**. Gloss checks for a saved rating before awarding XP. A support reference can help diagnose an API error without sharing the word or the answer. Closing the deck discards any pending retry.

In an empty wordbook, **Add word** asks for a word and definition. You can include the sentence you read it in, or expand **Part of speech, tags and notes** for more details. For examples, choose **More practice → Save and practice lucid** or **Add all five**. Opening Gloss alone leaves your wordbook untouched.

1. Match the meaning, recall the word with the answer hidden, and try a phrase, word form or sentence when one is available. A due review starts with recall. Common phrases include short explanations after you answer.
2. Choose **Write your own** to compare a sentence with an example or definition. You decide whether the meaning fits. This self-check earns no XP. If there’s no saved context, **Practice my sentence** lets you review the draft. **Save and practice** stores it as wordbook context and starts Sentence builder.
3. Return on a later day to try the word from memory. **Remember it later** requires a previous success and a correct typed answer on the first recorded attempt for that word on a different local day.

During practice, choose **Focus** to fill the window with the exercise and practice up to three words. The set keeps your current exercise, then takes due reviews before new words. **Exit focus** or Escape returns to the exercise with your current answer or writing draft intact. Practice started from the extension’s popup opens in Focus.

**See recap** shows each word, first-try results, retries and XP. Each answer already counts when you submit it. The recap adds no extra points. Once you’ve finished your scheduled words, Today shows the next review time and how many words you practiced today. Choose **Practice early** for an extra review.

**Wordbook** opens as stacks of books, one for each word. A longer book should stay in memory longer, a thicker one has had more practice, and the colour shows its part of speech. Small collections also show each meaning. **Shelf view** stands the books up, and **Card view** and **List view** show definitions and skill results. Every view keeps your search, tag, filter and sort order. Beside your words, Gloss shows one of them in its sentence and suggests three new ones a day. Open a word for its meaning, estimated memory curve, practice days and a link back to the sentence or video where you found it. Opening it leaves your schedule and scores unchanged. Choose **Need recall** to find words you haven’t practiced from memory and words you missed on your most recent first try.

**Progress** opens with your week, or last week until you practice again. **Save picture with words** draws it on your device with your words and totals. It excludes sentences, notes and sources. Below it are a calendar of up to a year, an estimate of which words are fading, reviews due in the next two weeks, how your collection grew, where you found your words, personal bests, word skills and ranks. Choose a day to see its reviews, accuracy, XP, time, recorded lookups and words.

Choose a date in [**The next two weeks**](docs/studio-forecast.png) to see the review count and open a word’s history. Overdue words count toward today. In **Words to revisit**, a plus sign beside an exercise shows how many other drills are available. Expand the exercise to see them. Open **Recall distribution** for the detailed memory chart.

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

Choose the streak challenge beside the flame on Today or Progress. Pick 3, 7, 14 or 30 consecutive days. One lookup or review earns the day. Your current run counts immediately when you change targets. Progress shows bronze, silver, gold and platinum medals for your best streak, total reviews and correct reviews. Their tiers come from lifetime counts and survive a broken streak. Medals add no XP.

Level 2 takes 100 XP and every later level takes 25 more than the one before. Libraries from before this change keep 10 XP for each correct answer. Eight ranks, from Explorer to Lexicographer, each give Pip something to wear. The default goal is 10 reviews. Use the pencil on Today or Progress to choose from 1 to 200. Changing the target leaves your streak and XP intact. A local calendar day with no activity breaks the streak. Re-importing a backup does not award extra XP. When merging independent offline copies, Gloss keeps the higher counter for each total, so overlapping work on separate devices can be undercounted.

### The extension popup

The popup looks up words, shows how many are ready and starts practice. Its settings cover lookup, subtitles, theme, text size and accent. Practice, progress, editing, backups and the daily goal are in the full app, which **Open Gloss** opens.

### Practice with your wordbook

Open **Sentence builder**, **Match**, **Flashcards** or **Typing recall** directly on Today. With an empty wordbook, each adds five starter words and starts. Expand **More practice** for the daily session. For the reasoning behind the lesson and progress displays, see the [learning design notes](LEARNING.md).

Choose **More practice → Start daily session** on Today. Each session starts with eight exercises, prioritizing due words and recent trouble spots. Exercises use saved definitions, reading context, examples and a small offline collection of word families and common pairings. When a sentence or a word family is unavailable, Gloss substitutes another exercise.

- Select an answer or press its number. For typing and fill-in-the-blank exercises, enter the saved word or phrase. Capitalization, extra spaces and straight or curly apostrophes are interchangeable.
- In **Sentence builder**, tap or drag tiles into place, or type the first letter of a word. Arrow keys move a placed tile and Backspace takes back the last one. After checking, every tile shows whether it was in the right order. A sentence you’ve built before comes back with two tiles that don’t belong. If none of your words have a suitable sentence, choose a word, write a 3–18 word sentence that includes it and select **Save and practice**.
- In **Match**, pair up to six words with their meanings. The clock starts with your first tap. Full rounds of six count for your best time.
- **Check answer** saves the result. **I don’t know** counts as a miss. Each first miss gets one retry, with a maximum of 12 exercises per session. Further misses stay due for a short SM-2 review. Every answer updates the daily total. An immediate retry cannot advance a word by multiple review intervals.
- **Typing recall** offers a focused round of up to eight distinct words plus retries. **History** shows partial and completed sessions, first-attempt misses and a way to practice just the missed words.
- In **Flashcards**, tap a card or press Space to flip it. Rate it with the buttons, 1–4, or by dragging it right for Good and left for Again. Flipping alone earns no XP. A correct early review leaves the next due date in place. A miss schedules a review in 10 minutes.
- Practice sounds are made on your device. The speaker button in any game turns them off for your account.
- Gloss keeps up to 250 sessions inside the encrypted account library and includes them in encrypted backups. [Review the storage and recovery details](SECURITY.md#practice-history) before clearing browser data.

### Deploying Gloss

See [beta hosting and backups](docs/operations.md) for a no-VPS trial, deployment checks, encrypted backups and optional Sentry reporting. Hosting and scheduled backups require separate configuration.

Serve the app and proxy `/v1/*` to the API on the same HTTPS origin. Pages have real addresses such as `/wordbook`, so serve `index.html` for any path that is not a file. `apps/web/vercel.json` does this on Vercel. Configure the exact installed extension origins on the server. Set `GLOSS_STUDIO_ORIGIN` to the public HTTPS app origin without a trailing slash and run `npm run build:production`. This builds the app, both extensions and the landing site and runs the artifact checks. The standalone static files alone cannot provide account access. A build with no configured extension origin cannot link to an account. See [deployment checks](SECURITY.md#before-release).

The [Studio deployment and extension linking plan](docs/studio-deployment.md) covers staging, production setup, store identities, and the Firefox rollout.

## Development

```bash
npm ci

# Run apps individually
npm run dev:api          # Private PostgreSQL by default, configured API with DATABASE_URL
npm run dev:extension
npm run dev:landing
npm run dev:web
npm run start:api        # Requires DATABASE_URL in the environment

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
# build:local already checks security. To repeat that check on local artifacts
GLOSS_LOCAL_BUILD=1 GLOSS_STUDIO_ORIGIN=http://localhost:5173 npm run check:security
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
npm run test:firefox-account # Two clean Firefox profiles using that account build
```

The [GitHub checks](.github/workflows/checks.yml) run the Chromium and Firefox suites in that build order. They finish with a production build against `https://studio.example.test` to verify release settings. The workflow does not publish artifacts.

The app regression build uses its own dist-regression directory. The extension and account tests overwrite dist directories. Never distribute them. The older app and extension regression suites explicitly enable the beta storage path with `GLOSS_OFFLINE_TEST=1`. The separate account test uses PostgreSQL and two browser profiles with external Google and dictionary fixtures. Run a fresh production build before packaging. Chromium exercises page selection, popup controls, messaging, accessibility, account storage and shared progress. Firefox uses WebDriver BiDi and a temporary copy of the add-on to verify practice history, legacy Drive migration, automatic uploads and locking. The PostgreSQL suite creates a temporary socket-only cluster and runs the API under a restricted database role. It ignores `DATABASE_URL`. See the [release checklist](SECURITY.md#before-release) for live checks.

See [CONTEXT.md](CONTEXT.md) for the complete product roadmap, API flow map, and security/encryption architecture.

See [Extension gaps and future features](docs/extension-roadmap.md) for the capture, source, and in-browser review backlog.
