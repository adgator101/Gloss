# Gloss security checklist

## Local Studio and wordbook backups

Standalone Studio stores words and study statistics in IndexedDB under the current origin. A private browser session, another origin, or another browser profile has a different wordbook. Clearing site data deletes it. The bundled Studio and the extension share browser extension storage. Both forms of local storage contain readable records. Anyone with access to the browser profile can read them.

The **Encrypted backup** option creates a separate `.gloss.enc.json` file with active words, definitions, notes, tags, source information, review schedules, aggregate learning statistics and available practice history. It excludes lookup history, settings, deletion records and account credentials. A previous practice record may still contain the spelling of a removed word. CSV, JSON and Anki TSV files remain readable without a key.

- Choose a unique passphrase. Each new backup has its own recovery key. Save it separately from the encrypted file. Anyone with either credential and the file can read the wordbook.
- Restoring writes ordinary local records. Words restored to the extension can be included in subsequent Drive syncs. Disable sync if you want to keep restored data on that device.
- The apps do not retain the passphrase or recovery key. A downloaded recovery key is a plaintext file. Losing both credentials makes the encrypted backup inaccessible.
- File imports are limited to 16 MiB. The extension rejects imports that would exceed 500 active words. Explicit imports can restore previously removed words. Normal Drive merges keep their deletion timestamps.

## Practice history

The last 100 mixed and typing sessions include session IDs, timestamps, exercise types, target words, correctness and retry flags. The app computes weak-word counts from these records on demand. It discards typed responses and tile selections when you move on. The session engine runs locally and makes no dictionary, AI or speech requests.

Each saved answer updates the local wordbook, review counters and encrypted practice history together. The history uses AES-256-GCM with a fresh 96-bit IV, authenticated version, device ID and record type. A non-extractable device key lives in IndexedDB. This works offline without signing in. The browser profile can use that key, including after you lock Drive. Local word records, their SM-2 state and aggregate review counters remain readable.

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

- `apps/extension/src/services/background.ts` enforces `isExtensionPage(sender)` (`!sender.tab` plus extension-origin URL check) on privileged actions (`open_popup_tab`, `settings_updated`, `auth_*`, `sync_*`, `cache_*`, `get_stats`). `sync_inspect` additionally requires `studio/index.html`.
- `packages/core/src/schema.ts` validates `sourceUrl` and `audioUrl` with `isSafeHttpUrl` at the schema boundary, caps string/array/SRS lengths (allowing long Unicode study notes), and requires `correctReviews <= totalReviews`.

## Phase 4 backend API (`apps/api`, unreleased)

- **Database isolation:** `apps/api/sql/001_init.sql` enables and forces PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) on `users`, `sessions`, `vaults`, `vault_records`, and `usage_quotas`. `PostgresApiStore` executes `set_config('app.current_user_id', $1, true)` inside every user-scoped transaction.
- **Sessions & CORS:** OAuth 2.0 PKCE (`S256`) + OIDC RS256 JWKS verification issues random opaque tokens stored only as SHA-256 hashes in `sessions` (revoked immediately on `/v1/auth/logout`). CORS permits only exact `GLOSS_WEB_ORIGIN` and configured `GLOSS_EXTENSION_ORIGINS`.
- **E2EE vault & optimistic locking:** `/v1/vault` stores wrapped DEK/KEK headers only; `/v1/records/:recordId` stores AES-256-GCM ciphertext rows with `expectedVersion` checks returning `409 Conflict` on stale concurrent writes.
- **AI & ephemeral speech:** `/v1/ai/evaluate-sentence` and `/v1/ai/enrich` require auth, enforce per-user daily quotas, treat user JSON as untrusted data, and validate model outputs strictly with Zod. `/v1/speech/assess` enforces a 2 MiB / 30s cap and allow-listed audio MIME types, zeroes the in-memory buffer after forwarding to Azure AI Speech, persists zero audio on the server, and enforces daily seconds quotas. Both return `503 { configured: false }` when credentials are absent.
- **Local dev note:** `MemoryApiStore` refuses to start unless `GLOSS_ALLOW_MEMORY_STORE=1` is set; production requires installing `pg` and wiring `PostgresApiStore` in `apps/api/src/index.ts`.

## Before release

- [ ] Run `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` and `npm audit --audit-level=high` from the repository root. CI uses the root lockfile.
- [ ] Run `npm run build:firefox` (builds both browsers), `npm run build:web`, `npm run build:landing`, then `npm run check:security`. The check reads both extension manifests, Studio and landing header configs (`apps/web/vercel.json`, `apps/landing/vercel.json`), HTML script tags, lockfile hashes, and secret/env boundaries across client and server directories (`apps/api/src`, `apps/web/{api,server}`). Pattern checks cannot identify every credential. Review new environment and build inputs. Only the public extension Google client ID is allow-listed in client bundles.
- [ ] Serve Studio and landing over HTTPS. Apply `apps/web/vercel.json` and `apps/landing/vercel.json` (or equivalent headers) on every route. Verify TLS 1.3, HSTS, CSP, MIME sniffing protection, referrer and permissions policies on deployed origins. Vite preview serves the same headers locally for Studio. Development HMR uses a separate configuration.
- [ ] Smoke-test lookup, accents, saving, audio, review and backups in both installed extensions. Use a test wordbook. Confirm a wrong credential leaves records unchanged, then test recovery in a clean profile.
- [ ] Update the public privacy disclosure and installation documentation when these development features ship. Run a live cross-client test with a disposable Google account, covering sign-in, legacy migration, automatic uploads, recovery, locking, session expiry and revocation before advertising encrypted sync.
