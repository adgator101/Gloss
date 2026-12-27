# Gloss security checklist

## Local Studio and wordbook backups

Standalone Studio stores words and study statistics in IndexedDB under the current origin. A private browser session, another origin, or another browser profile has a different wordbook. Clearing site data deletes it. The bundled Studio and the extension share browser extension storage. Both forms of local storage contain readable records. Anyone with access to the browser profile can read them.

The **Encrypted backup** option creates a separate `.gloss.enc.json` file with active words, definitions, notes, tags, source information, review schedules, aggregate learning statistics and available practice history. It excludes lookup history, settings, deletion records and account credentials. A previous practice record may still contain the spelling of a removed word. CSV, JSON and Anki TSV files remain readable without a key.

- Choose a unique passphrase. Each new backup has its own recovery key. Save it separately from the encrypted file. Anyone with either credential and the file can read the wordbook.
- Restoring writes ordinary local records. Words restored to the extension can be included in subsequent Drive syncs. Disable sync if you want to keep restored data on that device.
- The apps do not retain the passphrase or recovery key. A downloaded recovery key is a plaintext file. Losing both credentials makes the encrypted backup inaccessible.
- File imports are limited to 16 MiB. The extension rejects imports that would exceed 500 active words. Explicit imports can restore previously removed words. Normal Drive merges keep their deletion timestamps.

## Practice history

Studio retains up to 100 sessions, including focused word practice, mixed daily sessions, typing and sentence builder. Records include session IDs, timestamps, exercise types, target words, correctness and retry flags. Studio derives per-word skills and weak-word counts from these records in memory. It discards typed answers and tile selections when you move on. The practice engine runs locally. The optional pronunciation button in focused practice uses only English voices the browser identifies as local.

The word timeline and daily XP breakdown use those same records in memory. Opening a word’s history leaves the word out of the URL and makes no changes to the stored library. Saving a previously removed word excludes attempts from before its new save time from the timeline and recommendations. Older encrypted sessions can still contain its spelling until they leave the retained history.

**Write your own** keeps a draft in the current view. Comparing or revising the draft does not store it or send it for grading. When a word has no saved context, **Practice my sentence** opens a review dialog. Confirming **Save and practice** makes that sentence part of the readable local wordbook. It then follows the same export, backup and sync rules as any other saved context. The sentence stays out of the detailed practice log.

Focus sets group existing word exercises in memory. Switching between the exercise and Focus keeps the current input in the same view. Starting a word from Studio uses a fixed `#practice` fragment. Only the current view remembers which word is selected. Reloading opens Today. Closing or reloading the tab discards the set and unsaved input. Each submitted exercise still updates the encrypted history. The extension opens Focus with the fixed fragment `#focus`. Studio selects the word from local storage and removes the fragment on load.

Each saved answer updates the local wordbook, review counters and encrypted practice history together. The history uses AES-256-GCM with a fresh 96-bit IV, authenticated version, device ID and record type. A non-extractable device key lives in IndexedDB. This works offline without signing in. The browser profile can use that key, including after you lock Drive. Local word records, their SM-2 state and aggregate review counters remain readable. The counters include up to 14 active dates and daily review counts. XP is derived from correct reviews. Flashcard ratings and popup quizzes update aggregate counters and review dates without adding a detailed practice session.

Encrypted backups and encrypted Drive sync carry the records inside their respective vaults. A new browser encrypts them under its own device key after import. Repeated imports merge by session ID, keeping the most complete progress. CSV, regular JSON, Anki exports and unencrypted legacy Drive sync omit the detailed history. Clearing browser data can destroy both local records and their key. Keep an encrypted backup and its recovery key separately.

## Envelope v1

`packages/core/src/vault.ts` uses the browser's Web Crypto implementation. Each standalone vault gets a random ID and a new AES-256 data encryption key. The passphrase derives a wrapping key using PBKDF2-HMAC-SHA-256 with a 16-byte random salt and 600,000 iterations. A separate 32-byte random recovery secret wraps the same data key. The file contains both wrapped copies. The [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2) describes the work factor.

Each wrap and payload encryption uses [AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) with a fresh 12-byte IV and a 128-bit authentication tag. Authenticated data binds the format, version, owner ID and record type. The wordbook also authenticates the recovery wrap. Metadata, wrapped keys and ciphertext size are visible. Keep owner IDs opaque. For a future account-bound import, supply an independently trusted expected owner ID. A portable file alone cannot establish its sender or freshness.

The parser fixes the version, cipher and KDF parameters before deriving a key. Decryption and schema validation must succeed before either app updates storage. `changeVaultPassphrase` rewraps the data key without rewriting the wordbook. Existing copies still work with their previous credentials. Create a new vault if a recovery key is exposed.

## Drive sync in development builds

- The extension retains its existing direct Google sign-in and optional unencrypted sync until you enable a vault. The web API accepts only account-bound `gloss-sync-vault` envelopes. It checks Drive metadata before downloading and skips unmarked legacy files. Only the extension can migrate one. Take a backup first, update other clients and disable background uploads during setup. Encrypting the latest file cannot remove earlier readable copies.
- The sync payload includes words, notes, context, source URLs, removal records, learning statistics, lookup history and extension preferences. It uses the same key hierarchy as backups, a separate authenticated record type and the Google subject ID as owner. The owner ID, file metadata, sizes, times, KDF parameters and wrapped keys are visible. Access tokens and recovery secrets are excluded from the payload.
- A browser remembers a non-extractable Web Crypto key in IndexedDB to allow background sync. Locking or signing out removes this key and retains the account association to prevent accidental cross-account uploads. Session expiry alone leaves the key on the device. Use a separate browser profile for each account. A compromised browser or malicious same-origin code could read local records or use a saved key. Recovery keys are specific to each vault.
- Standalone sign-in uses the [authorization code flow](https://developers.google.com/identity/protocols/oauth2/web-server), PKCE S256, state and [OpenID Connect verification](https://developers.google.com/identity/openid-connect/openid-connect). The server processes the authorization code, Google credentials, verified email, subject ID, access token and encrypted wordbook in transit. It sets encrypted, host-only, Secure, HttpOnly, SameSite=Lax cookies. Login expires after 10 minutes and a session lasts at most 55 minutes. Sign-out clears the cookies and requests revocation. There is no refresh token or application database. Exclude cookies, authorization codes, request bodies and callback query strings from deployment logs.
- The API requires same-origin JSON POSTs except for the OAuth callback. The upload request limit is 4,000,000 bytes (returning `413` on oversized uploads, with strict integer `content-length` validation). Drive reads and writes are limited to 60 per account per minute **per running server instance** using bounded LRU eviction (no global lockout on cardinality spikes). Use the shared Postgres limiter in `apps/api` before scaling to multiple instances. The extension and sync merge allow 500 active words.
- The clients recheck file ID and revision before writing and stop on unknown formats, duplicates and detected conflicts. This check and the [Drive update](https://developers.google.com/workspace/drive/api/reference/rest/v3/files/update) are separate requests. Concurrent writes from different devices can still race. Keep separate backups. A valid old vault can be replayed.

## Extension message and schema hardening (development builds)

- The background worker checks the extension ID, top-level frame and exact extension page path for privileged messages. An open tab is valid for the bundled Studio. The [Chrome message sender fields](https://developer.chrome.com/docs/extensions/reference/api/runtime#type-MessageSender) distinguish a bundled page from an ordinary web page. Only the popup can manage cache, settings, stats and one-way sync. Both pages can check account state, sign in, sign out and run two-way sync. Only Studio can inspect a remote vault.
- Google tokens and account state use [extension session storage](https://developer.chrome.com/docs/extensions/reference/api/storage#storage_areas). The worker removes old local credentials on startup. Restarting the browser ends the sign-in session. A remembered Drive encryption key has a separate lifetime. Choose **Lock sync** or sign out to remove it.
- Disable **Save context sentence** to omit surrounding text, source title and page URL from new captures, including right-click saves and lookup history. This leaves earlier records intact. A settings read failure suppresses new context. A lookup still sends the selected word to dictionary providers.
- `packages/core/src/schema.ts` validates `sourceUrl` and `audioUrl` with `isSafeHttpUrl` at the schema boundary, caps string/array/SRS lengths (allowing long Unicode study notes), and requires `correctReviews <= totalReviews`.

## Phase 4 backend API (`apps/api`, unreleased)

The [Phase 4 server](apps/api/README.md) is separate from the same-origin Drive endpoint used by standalone Studio. The web app and extension do not yet use the Phase 4 endpoints.

- **Database isolation.** `DATABASE_URL` selects PostgreSQL. Run the migration as the schema owner, then use a restricted runtime role. Startup checks that [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) is active for `users`, `sessions`, `vaults`, `vault_records` and `usage_quotas`. Login uses a verified Google subject. Session lookup uses a SHA-256 token hash. Tenant reads, updates and revocation use the resolved user ID. All scopes expire at transaction end. The in-memory store requires an explicit local development opt-in.
- **Sessions and origins.** OAuth uses PKCE S256 and verified OIDC claims. Production requires explicit HTTPS API and web origins. Cookie writes and login initiation require an allowed Origin. Session tokens are opaque and revocable. IP limits use the direct socket peer. A reverse proxy shares that quota across clients. Enforce per-client limits at the trusted edge and review [forwarding header trust](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For) before changing this behavior.
- **Versioned vaults.** Vault headers and encrypted records require the current `expectedVersion` on update. A missing version on a header means create only. A stale write returns HTTP 409. The server sees record identifiers, versions, sizes, timestamps, wrapped key metadata and account information.
- **AI and speech.** Authenticated requests are rate limited and metered per user. Only enrichment from server-fetched dictionary definitions enters the shared cache. User-supplied definitions and sentences go to the configured model provider with `store: false`. Audio and reference text go to Azure when speech assessment is enabled. The API checks the WAV header and actual sample count, accepts up to 30 seconds of mono 16 kHz PCM16 (960,044 decoded bytes including the header), and charges whole seconds rounded up. The decoded buffer is cleared on success and failure. The service does not write audio to disk or the database. JavaScript strings, transport copies, infrastructure logs and provider retention remain separate concerns. Review [upload validation guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and provider settings before deployment.

## Security review and fixes

Locations refer to the pre-fix development snapshot `4b1bf6c`. All entries below have local fixes and regression coverage.

| Severity | Location (file:line) | Finding |
| --- | --- | --- |
| High | `apps/api/src/server.ts:427` | Private definitions could influence a shared enrichment result. Restricted cache use in `76acf4a`. |
| High | `apps/api/src/store.ts:349` | Login, session resolution and revocation lacked the required row-security scopes. Fixed and tested with a restricted PostgreSQL role in `2e71860`. |
| Medium | `apps/api/src/store.ts:448` | A stale client could overwrite newer vault key wraps. Added version checks in `ba3bb5d`. |
| Medium | `apps/api/src/services/speechCoach.ts:18` | Speech processing trusted declared duration and format and could leave the decoded buffer uncleared. Fixed in `2d3b435`. |
| Medium | `apps/api/src/server.ts:103` | Client-supplied forwarding headers influenced rate limits. Bound limits to the peer and tightened request origins in `d4b0e94`. |
| Medium | `apps/extension/src/services/background.ts:225` | Privileged messaging rejected Studio tabs and trusted missing sender URLs. Added page-specific permissions in `87f250a`. |
| Medium | `apps/extension/src/services/authService.ts:170` | Google credentials persisted in local storage. Moved credentials to session storage in `87f250a` and required it before sign-in in `7e15647`. |
| Medium | `apps/extension/src/services/background.ts:177` | Quick saves and lookup history could retain page metadata with context capture off. Fixed in `18dc61f`. |
| Medium | `apps/api/src/config.ts:56` | A production configuration could inherit a development web origin. Required explicit HTTPS origins in `020c1e2`. |

## Before release

- [ ] Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` and `npm audit --audit-level=high` from the repository root. CI uses the root lockfile.
- [ ] Run `npm run build:firefox` (builds both browsers), `npm run build:web`, `npm run build:landing`, then `npm run check:security`. The check reads both extension manifests, Studio and landing header configs (`apps/web/vercel.json`, `apps/landing/vercel.json`), HTML script tags, lockfile hashes, and secret/env boundaries across client and server directories (`apps/api/src`, `apps/web/{api,server}`). Pattern checks cannot identify every credential. Review new environment and build inputs. Only the public extension Google client ID is allow-listed in client bundles.
- [ ] Run the [browser and PostgreSQL tests](README.md#browser-and-database-tests). Use disposable profiles and test data. The automated tests simulate external providers.
- [ ] Serve Studio and landing over HTTPS. Apply `apps/web/vercel.json` and `apps/landing/vercel.json` (or equivalent headers) on every route. Verify TLS 1.3, HSTS, CSP, MIME sniffing protection, referrer and permissions policies on deployed origins. Vite preview serves the same headers locally for Studio. Development HMR uses a separate configuration.
- [ ] Smoke-test lookup, accents, saving, audio, review and backups in both installed extensions. Use a test wordbook. Confirm a wrong credential leaves records unchanged, then test recovery in a clean profile.
- [ ] Update the public privacy disclosure and installation documentation when these development features ship. Run a live cross-client test with a disposable Google account, covering sign-in, legacy migration, automatic uploads, recovery, locking, session expiry and revocation before advertising encrypted sync.
