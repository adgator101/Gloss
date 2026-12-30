# Gloss security checklist

## Account storage and wordbook backups

Studio and the extension store the encrypted library through the same PostgreSQL API. Each request authenticates the session. Writes compare the owner and server revision, and conflicts require a reload. A network failure can leave the result of a write unknown. For a flashcard, use **Retry save** in the same deck. For other unconfirmed changes, reload and check the saved state first. The app offers no offline write queue.

The API stores an encrypted index with separate encrypted pages, words, practice sessions, activity days, lookup entries and totals. Creation and credential rotation send the wrapped key header. Routine saves reuse the stored header. Rotation replaces the encrypted rows and revokes other sessions in one transaction. The server can observe record kinds, counts, ciphertext lengths, revisions and when writes occur. Study dates, scores, terms and other learning details stay inside the encrypted records. The client verifies the index and record membership before using a response. A warm client may reuse authenticated rows in memory within the same unlocked session after checking the account and server revision. See [the upgrade and storage notes](apps/api/README.md#how-the-account-library-scales).

The web unlock key lives in memory. Locking a web tab reloads it and leaves other sessions open. A hosted sign-in can preserve a destination and invitation key in tab session storage. The library copy of the display name stays encrypted. Invitations use a separate shared label after user action. Trusted extension session storage holds the active bearer and a random binding ID. Extension IndexedDB holds a session-bound unlock key for worker restarts. A hosted extension also stores the bearer encrypted with a non-exportable key in that same profile for up to 30 days of access. On browser restart a new binding requires unlocking again. Sign-out clears these entries. Anyone controlling the profile can potentially use the stored keys. Revoke lost devices on the website.

Changing the passphrase requires the current passphrase or recovery key. Save the replacement recovery key before committing. The client re-encrypts the library and the server commits the new revision and revokes other sessions together. Existing exported backups keep their original credentials. Deleting the account requires a web session created within ten minutes and typed confirmation.

### Optional sharing

Shared summaries are separate, server-readable records. The server accepts only the fields in [the sharing schema](packages/core/src/social.ts). Treat counts as self-reported. There is no public profile index. PostgreSQL enforces membership and accepted relationships for card delivery. Removal deletes both directions of the exchange. Blocking also prevents new requests in either direction. The blocked list is private to its owner through the API. Invitation checks can see whether the target has blocked the caller. They return the same message as an unavailable invitation. Users can retain independent copies of anything shared with them.

Invitation links are reusable and show a name to signed-in recipients. They grant no access to the wordbook or to cards. Keep a link private and reset it if forwarded. Names are self-selected. Accept only requests you recognize. The application checks the exact site and path on pasted invitations and validates the key again on the server. Lookup keys live separately from visible names. Only an exact email lookup against an opted-in account can create an email request. Account email changes remove the old lookup. Never record the submitted address or invitation key in logs.

Legacy profiles can contain readable wordbooks in IndexedDB or extension storage. Import requires confirmation and preserves those files. Only import your own data. Verify the result before clearing an old profile. A private development account belongs to a local workstation. Keep the development launcher off shared or public hosts.

The **Encrypted backup** option creates a separate `.gloss.enc.json` file with active words, definitions, notes, tags, source information, review schedules, aggregate learning statistics and available practice history. It excludes the account display name, lookup history, extension settings, deletion records and account credentials. A previous practice record may still contain the spelling of a removed word. CSV, JSON and Anki TSV files remain readable without a key.

- Choose a unique passphrase. Each new backup has its own recovery key. Save it separately from the encrypted file. Anyone with either credential and the file can read the wordbook.
- Restoring merges the selected data into the current encrypted account.
- The apps do not retain the passphrase or recovery key. A downloaded recovery key is a plaintext file. Losing both credentials makes the encrypted backup inaccessible.
- File imports are limited to 16 MiB. The encrypted account request must also fit in 16 MiB. Explicit imports can restore removed words.

## Linking and capture

On the configured hosted site, an extension content script handles a trusted click in the top frame on `/link` or `/account`. The extension exchanges a single-use code internally for its own session. The page receives a status. The Chrome fallback displays a code on explicit request. Chrome uses an exact origin allowlist. The optional [Firefox approval path](docs/studio-deployment.md#approve-a-firefox-installation) binds the grant to one exact installation origin and a verifier held by its background page. This proves possession of the verifier. It does not attest to the identity of a signed add-on. Approve only a trusted installation. As with any bearer credential, a stolen token and matching origin information could be used by a non-browser client. Only the development launcher offers automatic linking through `/v1/local/link`. A separate unlock is required to read words.

Saved page addresses drop their query and fragment. The exception is YouTube, where the address is rebuilt from a validated 11-character video ID and a number of seconds. Links back to an article add the saved sentence as a text fragment, which browsers do not send to the site. After an explicit link or unlock request, the capture stays in the original tab’s memory until the reader returns, closes the card or changes the lookup. Returning retries the save once. A retry keeps any existing entry, and removal always needs a separate action.

When a looked-up word is saved and due, the background worker sends that one word’s saved meaning, sentence and save date to the content script, which shows them in the closed shadow root. Nothing else from the library is sent. A content script can rate a word only with its exact save date, and each review has an ID so a repeated message counts once. The worker rejects reviews from anything but the extension’s own script in a web page. Caption lines are read from the page while a video plays. They stay in the memory of the tab and are stored only when you save a word with its sentence.

## Practice history

Studio retains up to 250 sessions, including focused word practice, mixed daily sessions, typing, sentence builder, matching rounds and flashcards. Records include session IDs, timestamps, exercise types, target words, correctness, retry and hint flags, flashcard ratings, XP, response times and the number of days since the previous review. A separate daily ledger keeps up to 371 days of totals for reviews, correct answers, XP, lookups and time spent, with no words. All of it stays inside the encrypted library and is only analysed on the device. **Save as a picture** draws the weekly recap locally. The file is not encrypted and contains saved words. Studio derives per-word skills and weak-word counts from these records in memory. It discards typed answers and tile selections when you move on. The practice engine runs locally. The optional pronunciation button in focused practice uses only English voices the browser identifies as local.

The word timeline and daily XP breakdown use those same records in memory. Opening a word’s history leaves the word out of the URL and makes no changes to the stored library. Saving a previously removed word excludes attempts from before its new save time from the timeline and recommendations. Older encrypted sessions can still contain its spelling until they leave the retained history.

**Write your own** keeps a draft in the current view. Comparing or revising the draft does not store it or send it for grading. When a word has no saved context, **Practice my sentence** opens a review dialog. Confirming **Save and practice** makes that sentence part of the encrypted wordbook. It then follows the same export, backup and sync rules as any other saved context. The sentence stays out of the detailed practice log.

Focus sets group existing word exercises in memory. Switching between the exercise and Focus keeps the current input in the same view. Starting a word uses the fixed address `/practice`, or the fragment `#practice` inside the extension. Only the current view remembers which word is selected. Reloading opens Today. Closing or reloading the tab discards the set and unsaved input. Each submitted exercise still updates the encrypted history. The extension opens Focus with the fixed fragment `#focus`. The app selects the word from the unlocked library and removes the fragment on load.

Each saved answer updates words, practice history and counters together in the same encrypted snapshot. The unlocked clients reuse the account journal in memory. Older browser journals use their existing device key during explicit imports.

## Envelope v1

`packages/core/src/vault.ts` uses the browser's Web Crypto implementation. Each standalone vault gets a random ID and a new AES-256 data encryption key. The passphrase derives a wrapping key using PBKDF2-HMAC-SHA-256 with a 16-byte random salt and 600,000 iterations. A separate 32-byte random recovery secret wraps the same data key. The file contains both wrapped copies. The [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2) describes the work factor.

Each wrap and payload encryption uses [AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) with a fresh 12-byte IV and a 128-bit authentication tag. Authenticated data binds the format, version, owner ID and record type. The wordbook also authenticates the recovery wrap. Metadata, wrapped keys and ciphertext size are visible. Keep owner IDs opaque. For a future account-bound import, supply an independently trusted expected owner ID. A portable file alone cannot establish its sender or freshness.

The parser fixes the version, cipher and KDF parameters before deriving a key. Decryption and schema validation must succeed before either app updates storage. `changeVaultPassphrase` rewraps the data key without rewriting the wordbook. Existing copies still work with their previous credentials. Create a new vault if a recovery key is exposed.

## Legacy Drive regression tests

Only the explicit legacy test build enables the previous Drive controls. Uploads require an encrypted, account-bound vault. Existing readable files require explicit migration. Review old copies separately, including Drive revisions. The default extension has no identity permission or Drive connection in its extension-page policy.

## Extension message and schema hardening (development builds)

- The background worker checks the extension ID, top-level frame and exact extension page path for privileged messages. An open tab is valid for the bundled Studio. The [Chrome message sender fields](https://developer.chrome.com/docs/extensions/reference/api/runtime#type-MessageSender) distinguish a bundled page from an ordinary web page. Only the popup can manage cache, settings, stats and one-way sync. Both pages can check account state, sign in, sign out and run two-way sync. Only Studio can inspect a remote vault.
- Page controls live in a closed shadow root. Save actions check [trusted browser input](https://developer.mozilla.org/en-US/docs/Web/API/Event/isTrusted). Page scripts receive no session secrets. Content scripts request the selected word’s status and public display settings through the background worker.
- Disable **Save context sentence** to omit surrounding text, source title and page URL from new captures, including right-click saves and lookup history. This leaves earlier records intact. A settings read failure suppresses new context. A lookup still sends the selected word to dictionary providers.
- `packages/core/src/schema.ts` validates `sourceUrl` and `audioUrl` with `isSafeHttpUrl` at the schema boundary, caps string/array/SRS lengths (allowing long Unicode study notes), and requires `correctReviews <= totalReviews`.

## Phase 4 backend API (`apps/api`, unreleased)

[API deployment instructions](apps/api/README.md#postgresql-setup) cover roles, TLS, sign-in and extension linking.

- **Database isolation.** Production uses [verified node-postgres TLS](https://node-postgres.com/features/ssl). Startup checks [forced row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) on users, sessions, vaults, vault records, quotas, account libraries, friend profiles, invitation keys, connections, blocks and cards. The runtime role cannot own those tables or create objects in the public schema.
- **Sessions and origins.** OAuth uses PKCE S256 and verified OIDC claims. Production requires explicit HTTPS API and web origins. Cookie writes and login initiation require an allowed Origin. Session tokens are opaque and revocable. IP limits use the direct socket peer. A reverse proxy shares that quota across clients. Enforce per-client limits at the trusted edge and review [forwarding header trust](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/X-Forwarded-For) before changing this behavior.
- **Versioned vaults.** Vault headers and encrypted records require the current `expectedVersion` on update. A missing version on a header means create only. A stale write returns HTTP 409. The server sees record identifiers, versions, sizes, timestamps, wrapped key metadata and account information.
- **AI and speech.** Authenticated requests are rate limited and metered per user. Only enrichment from server-fetched dictionary definitions enters the shared cache. User-supplied definitions and sentences go to the configured model provider with `store: false`. Audio and reference text go to Azure when speech assessment is enabled. The API checks the WAV header and actual sample count, accepts up to 30 seconds of mono 16 kHz PCM16 (960,044 decoded bytes including the header), and charges whole seconds rounded up. The decoded buffer is cleared on success and failure. The service does not write audio to disk or the database. JavaScript strings, transport copies, infrastructure logs and provider retention remain separate concerns. Review [upload validation guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and provider settings before deployment.

## Error references and support access

The account clients translate HTTP failures into local messages via [the shared error type](packages/core/src/errors.ts) and [account error mapping](packages/account/src/problems.ts). Unknown exceptions get a fixed fallback. A flashcard retry keeps its original session ID, attempt position, word, rating and elapsed time. It checks the latest saved session before submitting another change. The in-memory retry ends when the deck closes.

The [API trace](apps/api/src/trace.ts) generates a fresh random `X-Gloss-Request-Id` for each request. The handler writes one JSON event to standard error on JSON failures, except expected signed-out checks on `/v1/auth/me`. It includes a UTC timestamp, reference, allow-listed route template and method, status, error code and elapsed milliseconds. The server ignores any incoming reference. Status codes describe the response and cannot identify every root cause. Offline requests may never reach the API.

Never include request or response bodies, full paths, query strings, client headers, IPs, identity, study data, OAuth details, ciphertext, raw exceptions, SQL parameters or stack traces in these events. Configure reverse proxies, database logging and hosting separately. Limit log volume and retention at the sink. The application has no log search endpoint or operator role. See the [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

### Future superadmin access

1. Send only the above fields to a separate, encrypted log store. Use a write-only service identity, restrict readers, index exact references and expire diagnostic events after seven days. Apply rate and volume limits and alert on dropped events. Confirm expiry, including backups, before exposing a console.
2. Require staff authentication with MFA, an explicit time-limited diagnostics permission and a support case. Deny access by default, including to ordinary accounts. Authorize on the server for every lookup. A reference grants no access.
3. Support one exact reference at a time. Return only validated fields. Disable browsing, account searches, exports and joins with user tables. Keep the diagnostic service separate from library credentials and decryption keys.
4. Record staff identity, case, time, reference and outcome for every allowed and denied lookup in a separate tamper-resistant audit trail. Review access regularly. Test revoked permissions, enumeration limits, log injection, expiry, redaction and sink failure before rollout.

## Account and practice review, 29 December 2026

Source locations refer to `c8d735f`. Scope included code review, dependency and bundle checks, local browser tests and disposable PostgreSQL integration tests. External providers were simulated. Production configuration, live identity providers and sustained load remain unverified.

| Severity | Location (file:line) | Finding |
| --- | --- | --- |
| High | `apps/extension/src/services/background.ts:133,316`, `apps/extension/src/FloatingToolTip.tsx:812` | A stale reading card could operate on a newly linked account. Actions now verify the link and saved word revision. Account changes invalidate pending actions. |
| High | `apps/extension/src/services/background.ts:243`, `apps/extension/src/FloatingToolTip.tsx:774` | A keyboard lookup could reach the wrong frame. One focused frame can claim a shortcut and editable fields are excluded. |
| Medium | `packages/account/src/account.ts:199`, `apps/web/src/Account.tsx:69` | Sign-out failure could leave sibling tabs unlocked. The browser locks them immediately and offers a revocation retry. The extension warns on unconfirmed revocation. |
| Medium | `apps/api/src/services/dictionaryProxy.ts:164`, `apps/api/src/store.ts:808,897` | Shared cache entries could retain phrases and misses. Old rows are excluded, rate keys are opaque and maintenance prunes in bounded batches. |
| Medium | `apps/api/src/server.ts:417`, `packages/core/src/libraryRecords.ts:19` | Oversized batches consumed validation work for every row. Requests now have byte and record limits before per-row validation. |

## PostgreSQL and extension security review

Locations refer to `d943e9f`. Changes are in `d6452fc`, `772628d` and subsequent client commits.

| Severity | Location (file:line) | Finding |
| --- | --- | --- |
| High | `packages/core/src/syncEngine.ts:18` | Legacy Drive uploads could expose a previous account’s words. Uploads now require owner-bound encryption. |
| High | `apps/extension/src/content.tsx:86` | Page scripts could operate exposed tooltip controls. The root is closed and actions require trusted input. |
| Medium | `apps/api/src/index.ts:18` | Database connections lacked mandatory production TLS verification. Production now requires verify-full. |
| Medium | `apps/api/src/store.ts:339` | The startup check accepted privileged owners. It now rejects privileged roles, ownership and schema creation. |
| Medium | `apps/api/src/store.ts:509` | Record reads and storage were unbounded. The API now paginates and enforces quotas. |
| Medium | `apps/api/src/server.ts:381` | Client clocks could hide changes. Reads now use committed server revisions. |
| Medium | `apps/extension/src/services/wordService.ts:630` | Captures could retain URL secrets. New captures strip queries and fragments and omit credentialed URLs. |
| Medium | `apps/extension/src/services/syncService.ts:319` | Remote settings could reverse a capture opt-out. Legacy merges preserve the local opt-out. |
| Medium | `apps/extension/src/services/wordService.ts:713` | Deleted records retained sensitive fields and cleared history could return. Deletion records now retain minimal fields and full clears carry a cutoff. |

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
- [ ] Set the production HTTPS Studio origin, run `npm run build:production` and verify packaged IDs. Confirm the private database role, certificate chain, migrations, backups and restoration on the target infrastructure.
- [ ] Run the [browser and PostgreSQL tests](README.md#browser-and-database-tests). Use disposable profiles and test data. The automated tests simulate external providers.
- [ ] Serve Studio and landing over HTTPS. Apply `apps/web/vercel.json` and `apps/landing/vercel.json` (or equivalent headers) on every route. Verify TLS 1.3, HSTS, CSP, MIME sniffing protection, referrer and permissions policies on deployed origins. Vite preview serves the same headers locally for Studio. Development HMR uses a separate configuration.
- [ ] Check Firefox approval in two fresh profiles without registering UUIDs. Verify that a revoked device cannot sync and that a blocked user cannot send requests or read previously shared cards.
- [ ] Smoke-test lookup, accents, saving, audio, review and backups in both installed extensions. Use a test wordbook. Confirm a wrong credential leaves records unchanged, then test recovery in a clean profile.
- [ ] Update the public privacy and store disclosures before shipping. Test live Google login, extension pairing, recovery, migration, account switching and session expiry with disposable data.
