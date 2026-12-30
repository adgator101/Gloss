<div align="center">
  <img src="apps/extension/public/favicon.svg" width="72" height="72" alt="Gloss icon" />
  <h1>Gloss</h1>
  <p>Instant definitions, movie subtitle lookup, personal wordbook, spaced repetition, and the upcoming Gloss Studio web app for sentence formulation and speech practice.</p>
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

This npm workspaces monorepo uses React 19, TypeScript 6, Vite 8, Tailwind CSS 4 and Lucide. The browser extension targets Manifest V3. Studio uses IndexedDB in a standalone browser tab and extension storage when opened from the popup. Shared TypeScript modules handle SM-2, practice, validation with Zod and encryption with Web Crypto. Standalone Google Drive sign-in uses an optional Node.js serverless route (`apps/web/api/drive.ts`) with JOSE. The Phase 4 backend foundation (`apps/api`) adds a PostgreSQL 15+ schema with `FORCE ROW LEVEL SECURITY`, DB-backed revocable PKCE sessions, optimistic-locked E2EE sync records, a cached dictionary/lexical proxy, an AI sentence coach, and ephemeral Azure Speech pronunciation assessment. Tests use the Node test runner.

## Try Gloss Studio locally

Use Node.js 24 or newer from the workspace root. Studio is a React and Vite SPA that runs without an account. Run `npm ci` and `npm run dev:web`, then open the localhost URL. Select **Add all five** to try the sample collection or **Add word** to start your own.

### Use captured words in Studio

Run `npm run build:extension` and load `apps/extension/dist` as an unpacked Chromium extension, or run `npm run build:firefox` and load the manifest in `apps/extension/dist-firefox` as a temporary Firefox add-on. Save a word from a webpage or subtitle. Click **Studio** in the popup to open the same wordbook in a tab. Edits and reviews appear in the extension. This path works offline and requires no account.

Standalone Studio keeps a separate wordbook in this browser's IndexedDB. Use **Words → Export** in the extension and **Import wordbook** in Studio to transfer a released beta JSON file or a new encrypted backup. Keep each backup's recovery key separately.

### Practice with your wordbook

Choose **Start daily session** in Studio or **Daily session** from the extension’s study tab. Each session starts with eight exercises, prioritizing due words and recent trouble spots. Exercises use saved definitions, reading context, examples and a small offline collection of word families and common pairings. When a sentence or a word family is unavailable, Studio substitutes another exercise.

- Select an answer or press its number. For typing and fill-in-the-blank exercises, enter the saved word or phrase. Capitalization, extra spaces and straight or curly apostrophes are interchangeable.
- In **Sentence builder**, choose tiles to reconstruct the original sentence. Select a placed tile to return it to the bank. **Start over** clears the line.
- **Check answer** saves the result. **I don’t know** counts as a miss. Each first miss gets one retry, with a maximum of 12 exercises per session. Further misses stay due for a short SM-2 review. Every answer updates the daily total. An immediate retry cannot advance a word by multiple review intervals.
- **Typing recall** offers a focused round of up to eight distinct words plus retries. **Practice history** shows partial and completed sessions, first-attempt misses, and a way to practice just the missed words. You can still choose **Flashcards** for due cards.
- Studio keeps the last 100 sessions encrypted locally and includes them in encrypted backups and encrypted Drive sync. [Review the storage and recovery details](SECURITY.md#practice-history) before clearing browser data.

### Optional encrypted Drive sync

1. Back up your wordbook first. Update the extension on all devices and turn off **Auto-sync** during setup. Older builds can still write readable data.
2. Open the bundled Studio and choose **Drive sync → Sign in with Google → Set up encrypted sync**. The extension uses its own OAuth configuration. See [the extension example](apps/extension/.env.example).
3. Choose a unique passphrase of at least 12 characters, save the recovery key separately and choose **Enable encrypted sync**. If you already have a beta Drive file, the extension merges both copies before replacing the current file. Previous revisions may remain readable.
4. Enable **Auto-sync** in extension settings if desired. On other devices, sign in with the same account and unlock the existing vault with either credential. **Lock sync** removes the local sync key and pauses transfers. Local words remain available. Use a separate browser profile for a different Google account.

Standalone Studio can also start a new vault or unlock one. It sends encrypted wordbooks only. Migrate any existing readable Drive file from the extension first. Standalone sync runs while Studio is open, signed in and unlocked. Use **Sync now** to check for updates immediately. See [security and privacy boundaries](SECURITY.md) for limits and recovery.

### Configure Google sign-in for standalone Studio

This is optional. Serving only `apps/web/dist` supports local work and file transfer. For sign-in, run the Vite dev or preview server, or serve [the Node handler](apps/web/api/drive.ts) at `/api/drive` on the same origin.

- Enable Drive API and configure a [Google web OAuth client](https://developers.google.com/identity/protocols/oauth2/web-server) in the same Cloud project as the extension. Request `openid`, `email` and [Drive app data](https://developers.google.com/workspace/drive/api/guides/appdata). Allow test accounts if the project is in testing.
- Register the exact callback, such as `http://localhost:5173/api/drive` for development or `https://studio.example.org/api/drive` for deployment. The web client and extension have separate redirect URIs.
- Copy [apps/web/.env.example](apps/web/.env.example) to `apps/web/.env.local` and set `GLOSS_ORIGIN` to the exact origin without a trailing slash. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and a random 32-byte base64url `GLOSS_SESSION_KEY` on the server. The example contains a key generation command. Keep these values out of `VITE_*` variables. Restart Vite and open the configured origin.

## Development

```bash
npm install

# Run apps individually
npm run dev:api          # Phase 4 API (set GLOSS_ALLOW_MEMORY_STORE=1 for local dev without Postgres)
npm run dev:extension
npm run dev:landing
npm run dev:web
npm run start:api

# Verify everything
npm run typecheck        # core, api, extension, landing, web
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

See [CONTEXT.md](CONTEXT.md) for the complete product roadmap, API flow map, and security/encryption architecture.
