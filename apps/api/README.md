# Gloss API (`@gloss/api`) — Phase 4 Backend

The Node API serves hosted Studio, bundled Studio and the extension through `/v1`. All runtime account data uses PostgreSQL. Only tests instantiate the in-memory adapter.

- PostgreSQL 15+ uses [versioned migrations](sql/meta/_journal.json) with forced row-level security on tenant tables. Drizzle ORM handles device and friend queries on the tenant transaction. Library patches, bulk writes, locking and security policies use explicit SQL.
- **Auth:** OAuth 2.0 Authorization Code + PKCE (`S256`) + OIDC RS256 JWKS verification + DB-backed **SHA-256 hashed opaque session tokens** with instant server-side revocation (`/v1/auth/*`).
- **E2EE Vault Sync:** Stores only client-side **AES-256-GCM** wrapped key headers (`/v1/vault`) and individual encrypted records with **optimistic version locking** (`409 Conflict` on races, delta sync via `?since=`, eliminates Drive's 4 MB single-file limit & TOCTOU races).
- **Cached Dictionary & Lexical Proxy:** Shared Postgres cache over Free Dictionary → Wiktionary (with required `User-Agent` header) → Datamuse `sp=`/`sl=`, plus `/v1/dictionary/:word/lexical` (`rel_syn`, `rel_ant`, `rel_rhy`, `ml=`).
- **AI Sentence Coach & Phraseology Enrichment:** OpenAI-compatible strict JSON evaluator (`/v1/ai/evaluate-sentence`) and word enrichment (`/v1/ai/enrich`) bounded by per-user daily quotas.
- **Ephemeral Phoneme-Level Speech Assessment:** Azure AI Speech pronunciation assessment proxy (`/v1/speech/assess`) with a 30-second limit and daily quotas. Send a canonical 44-byte WAV header and one mono 16-bit PCM data chunk at 16 kHz, as base64 with MIME type `audio/wav` or `audio/wave`. This is a subset of [Azure short audio formats](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-speech-to-text-short#audio-formats). The API measures samples and rounds up to whole seconds. If sent, `durationSeconds` must match. It clears the decoded buffer on every exit. JavaScript strings and internal transport copies cannot be guaranteed to be wiped.

Use `expectedVersion: 0` to create a vault header or record. Omitting the version on a header also requests creation. Updates must include the version returned by the last successful read or write. On HTTP 409, fetch the current version and resolve the conflict before retrying.

The optional proxy caches only exact, defined single-word results for up to seven days. It bypasses the shared cache for misses, phrases and alternative spellings. Old entries become unreadable to the proxy on upgrade. Each process removes up to 500 expired or unverified dictionary rows and 500 expired rate buckets per pass, skipping locked rows. It runs on startup, then every minute or after one second when a batch fills. Disable logging of dictionary paths and query strings in the proxy and hosting layer. External dictionaries still receive requests.

For `POST /v1/ai/enrich`, sending a word alone uses a public dictionary definition and allows reuse of eligible results. Supplying a definition always uses a private, uncached request against the caller's quota. Reapplying the schema discards legacy enrichment cache entries. Gloss requests `store: false` from the model provider. Verify the provider's data retention terms before enabling this service.

Production requires exact HTTPS values for `GLOSS_API_ORIGIN` and `GLOSS_WEB_ORIGIN`. The optional `GLOSS_EXTENSION_ORIGINS` list accepts only exact `chrome-extension://` and `moz-extension://` origins. Cookie-authenticated writes and login initiation require an allow-listed `Origin`. Network rate limits use the direct peer address. PostgreSQL stores HMAC bucket keys derived with a shared server secret. Rotate the session key across replicas together. Rotation resets rate windows. Forwarding headers are ignored, so a deployment behind a proxy shares the proxy's quota and should also enforce per-client limits at the trusted edge.

## PostgreSQL setup

For an isolated development database and local sign-in, see the [Studio quick start](../../README.md#try-gloss-studio-locally). The steps below configure the deployable service.

1. Provision a dedicated PostgreSQL 15+ database. Back up existing data and test restoring it before upgrading.
2. Provision a dedicated runtime login through your secret manager. Keep this role outside privileged groups. On a fresh database, create the login once.

```sql
CREATE ROLE gloss_runtime LOGIN NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS;
```

   Run `NODE_ENV=production npm run db:migrate` from the repository root in a migration job with `GLOSS_MIGRATION_URL` set to the schema owner connection. Use verified TLS as below. Keep the owner secret out of the API environment. Development startup runs the same migrator automatically.

   [The migration runner](src/migrations.ts) locks one connection, checks the applied hashes and ordering, then runs pending Drizzle migrations. The first run adopts older installations by reapplying the idempotent schema and role grants before adding devices and friends. Future changes must append a new SQL file and entry in [the journal](sql/meta/_journal.json) with the next index and an increasing timestamp. Keep [the ORM mappings](src/schema.ts) aligned. Never edit an applied file. Test fresh and upgraded databases with `npm run test:postgres`.

3. Set server variables from [.env.example](.env.example). The production `DATABASE_URL` must use PostgreSQL over TCP with `?sslmode=verify-full` as the only query parameter. Provide any private CA via `NODE_EXTRA_CA_CERTS` at process startup. Use the restricted login. Production startup checks ownership, privileges, server version and forced row security on tenant tables and partitions. Access library rows through the parent only. Direct partition access has no permissive policy.
4. Set both public origins to the same HTTPS Studio origin. Register `/v1/auth/google/callback` there with the Google web client. Configure Google credentials, a private 32-byte random session key and exact extension origins. Keep all secrets server-side. Start the service with `NODE_ENV=production npm run start:api` and expose only the reverse proxy. Forward cookies, Origin and Authorization unchanged. Disable caching and request-body logging. Check `/v1/health` and exercise a real authenticated save and recovery on another device.
5. Build clients with `GLOSS_STUDIO_ORIGIN` set to the same HTTPS origin. Verify that the packaged extension ID matches the allow-list. Set `GLOSS_FIREFOX_APPROVAL=1` for [profile-specific Firefox approval](../../docs/studio-deployment.md#approve-a-firefox-installation) and forward the `X-Gloss-Installation` header without logging it. Never allow wildcard origins.

## How the account library scales

The API uses the existing `pg` pool and parameterized SQL. [The store](src/store.ts) sets transaction-local tenant scope and [the library repository](src/libraryStore.ts) owns the statements for reads, locking, bulk inserts and deletes. PostgreSQL enforces foreign keys, row security, size and count constraints. The TypeScript query types are declarations. Run the PostgreSQL suite against each schema change to verify the actual result shapes and permissions.

| Relation | Scope |
| --- | --- |
| `account_libraries` | One row per account. Holds the current revision, wrapped key, encrypted index with preferences and lookup history, and storage usage. Existing accounts initially retain the earlier sealed snapshot. |
| `library_words` | One encrypted record per word including its review schedule or deletion marker. Up to 10,000. |
| `library_practice_sessions` | Up to 250 encrypted practice sessions, including incomplete ones. |
| `library_activity_days` | Up to 371 days of encrypted learning activity. |
| `library_stats` | One encrypted aggregate with lifetime counters, XP, streaks, goals and related settings. |

The last four are list partitions of `library_entries`. Each entry belongs to its account through a cascading foreign key. The primary key contains the owner, kind and random IV. A second index on owner and creation revision serves incremental reads. The client authenticates the revision and ordered row identifiers inside the encrypted index. It rejects incomplete responses. The API can see which kinds changed, their sizes and counts. It cannot query XP, accuracy or word content. There is no product analytics event stream.

A save locks the matching account revision, removes superseded rows and inserts replacements in batches. Usage changes come from the actual deletions and insertions. The index, usage and affected rows commit together. This avoids a database scan to recompute usage. A new device still reads all current records. The client still validates and compares the collection and uploads an encrypted index whose size grows with the number of records. Writes to one account serialize. The 10,000-word tests cover correctness at the collection limit. They do not measure production throughput or latency under concurrent user load.

The [10,000-word fixture](../../packages/core/tests/library.test.ts) with short definitions measured a 1,519,665-byte legacy lookup PUT and a 254,810-byte indexed PUT. That includes the index and the change to recent history. The two changed records and removal IDs used 579 bytes. These are uncompressed JSON request sizes for a single synthetic lookup. The test guards the full request size against regression.

**Readiness.** Check `GET /v1/health` on every instance for `features.libraryRecords: true`, `features.friends: true` and `features.accountInvites: true` before updating clients. A successful status alone can also come from an older server. [Error references](../../SECURITY.md#error-references-and-support-access) correlate failed requests with sanitized diagnostic events.

**Upgrade order.** Back up the database, apply the schema and grants, replace all instances of the API, then update Studio and the extensions together. The local launcher applies pending migrations on restart. The first confirmed write from an unlocked updated client converts a legacy snapshot within the transaction. A failed conversion preserves the old revision. Allow for the new record overhead near the 16 MiB limit. Older clients cannot read converted libraries. Rolling back requires a compatible reader or a coordinated restore of the pre-upgrade backup.

## Friends and sharing

[Drizzle queries](src/friendLists.ts) use the same checked-out PostgreSQL client and transaction-local tenant as [mutations](src/connections.ts). Forced row security covers all five relations. The public API never returns another person’s account identifier or email.

| Relation | Purpose |
| --- | --- |
| `friend_profiles` | One shared name per participating account, plus request and nudge preferences. Previously issued handles stay valid until a link reset. |
| `friend_invites` | A separate row for each enabled lookup method. Unique keys index random invitation UUIDs or keyed email digests. |
| `friendships` | One row per unordered pair. Only the recipient can accept. A person can have up to 100 accepted friends and outgoing requests combined. Incoming requests use their own pages. |
| `friend_cards` | One summary per relationship, sender and card type. A conditional upsert enforces the 24-hour nudge cooldown. Disconnecting removes both people’s cards and nudges. |
| `friend_blocks` | A block closes the connection in the same transaction. Both the application and an insert policy check for blocks before creating a new connection. Only the person who blocked can unblock. |

Requests, cards and blocked contacts return up to 12 rows each, with a `next` cursor. Fetch older results with `GET /v1/friends?view=cards&before=<next>`, substituting `requests` or `blocked` for the other lists. A timestamp and UUID determine order. Refresh from the first page if the cursor row is removed. Mutations use a strict action schema and the expected account ID. Each connection is serialized on invitation using a consistent lock order. The server derives identity from the authenticated session.

[Migration 005](sql/005_account_invites.sql) preserves existing friendships. Deploy it before updating API instances. Links keep the invitation key in a fragment. The signed-in client submits it in a JSON body. An invitation preview is read-only. For email discovery the server derives a domain-separated HMAC from the verified address and `GLOSS_SESSION_KEY`. No address lookup is enabled without this key. Rotating it invalidates existing email lookups. Affected users must opt in again. Requests use a shared limit of 20 per sender per hour and previews allow 60 per hour.

`GET /v1/friends?view=name` returns only the caller’s account ID and existing shared label for the account editor. Updating the encrypted name and updating that label are separate writes. If the second cannot be confirmed, check Privacy & nudges before retrying.

## Account protocol

- The web session uses an HttpOnly cookie. A trusted approval click requests a two-minute single-use code through `POST /v1/auth/pair`. The extension redeems it at `POST /v1/auth/redeem` on an allowed origin for a separate 30-day bearer. Chrome also supports an explicit manual fallback. With Firefox approval enabled, the API binds the automatic grant to the browser installation and a one-time verifier. Its bearer is scoped to that installation.
- Web-only `/v1/devices` lists active sessions, revokes individual or all sessions and supports account deletion with recent authentication. A successful library rotation revokes other sessions in the write transaction.
- `/v1/friends` supports account invitations, request previews, optional email discovery, requests, removal, nudges, sending and withdrawing summaries. `?view=updates` returns one pending request or the latest received update in 24 hours. Sharing stores validated summaries outside the encrypted wordbook. Each pair has a unique relationship and one row per sender and card type.
- `GET /v1/library?view=version` checks identity and revision without fetching any ciphertext. `GET /v1/library` retrieves the encrypted index and rows, or the previous snapshot on an unconverted account. A client holding a verified baseline can request `?since=N` to fetch the current index and only the live rows created after revision N. The index determines which old rows to discard.
- `PUT /v1/library` accepts the owner-bound envelope, expected version and a batch of encrypted inserts and removals for the new format. Version zero creates the library. A stale revision returns 409. Requests and the combined stored envelope and record ciphertext are each limited to 16 MiB.
- The separate records API paginates by exclusive server revision. Use the response cursor while more results are available. Per-account limits are 10,000 records and 16 MiB of ciphertext.
- Every database transaction that touches a tenant table sets a local scope based on a verified subject, token digest or authenticated user ID. The scope expires at transaction end.

Run `npm run test:account` on Linux as a non-root user with Chromium and PostgreSQL server tools available. The private test database ignores `DATABASE_URL`. No live provider credentials are needed.
