# Gloss API (`@gloss/api`) — Phase 4 Backend

The Node API serves hosted Studio, bundled Studio and the extension through `/v1`. All runtime account data uses PostgreSQL. Only tests instantiate the in-memory adapter.

- **Database:** PostgreSQL 15+ schema with **FORCE Row-Level Security (RLS)** on every user-owned table ([sql/001_init.sql](sql/001_init.sql)).
- **Auth:** OAuth 2.0 Authorization Code + PKCE (`S256`) + OIDC RS256 JWKS verification + DB-backed **SHA-256 hashed opaque session tokens** with instant server-side revocation (`/v1/auth/*`).
- **E2EE Vault Sync:** Stores only client-side **AES-256-GCM** wrapped key headers (`/v1/vault`) and individual encrypted records with **optimistic version locking** (`409 Conflict` on races, delta sync via `?since=`, eliminates Drive's 4 MB single-file limit & TOCTOU races).
- **Cached Dictionary & Lexical Proxy:** Shared Postgres cache over Free Dictionary → Wiktionary (with required `User-Agent` header) → Datamuse `sp=`/`sl=`, plus `/v1/dictionary/:word/lexical` (`rel_syn`, `rel_ant`, `rel_rhy`, `ml=`).
- **AI Sentence Coach & Phraseology Enrichment:** OpenAI-compatible strict JSON evaluator (`/v1/ai/evaluate-sentence`) and word enrichment (`/v1/ai/enrich`) bounded by per-user daily quotas.
- **Ephemeral Phoneme-Level Speech Assessment:** Azure AI Speech pronunciation assessment proxy (`/v1/speech/assess`) with a 30-second limit and daily quotas. Send a canonical 44-byte WAV header and one mono 16-bit PCM data chunk at 16 kHz, as base64 with MIME type `audio/wav` or `audio/wave`. This is a subset of [Azure short audio formats](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-speech-to-text-short#audio-formats). The API measures samples and rounds up to whole seconds. If sent, `durationSeconds` must match. It clears the decoded buffer on every exit. JavaScript strings and internal transport copies cannot be guaranteed to be wiped.

Use `expectedVersion: 0` to create a vault header or record. Omitting the version on a header also requests creation. Updates must include the version returned by the last successful read or write. On HTTP 409, fetch the current version and resolve the conflict before retrying.

For `POST /v1/ai/enrich`, sending a word alone uses a public dictionary definition and allows reuse of that result. Supplying a definition always uses a private, uncached request against the caller's quota. Reapplying the schema discards legacy enrichment cache entries. Gloss requests `store: false` from the model provider. Verify the provider's data retention terms before enabling this service.

Production requires exact HTTPS values for `GLOSS_API_ORIGIN` and `GLOSS_WEB_ORIGIN`. The optional `GLOSS_EXTENSION_ORIGINS` list accepts only exact `chrome-extension://` and `moz-extension://` origins. Cookie-authenticated writes and login initiation require an allow-listed `Origin`. Network rate limits use the direct peer address. Forwarding headers are ignored, so a deployment behind a proxy shares the proxy's quota and should also enforce per-client limits at the trusted edge.

## PostgreSQL setup

For an isolated development database and local sign-in, see the [Studio quick start](../../README.md#try-gloss-studio-locally). The steps below configure the deployable service.

1. Provision a dedicated PostgreSQL 15+ database. Back it up and apply [sql/001_init.sql](sql/001_init.sql) as the migration owner using `psql -v ON_ERROR_STOP=1 --single-transaction -f apps/api/sql/001_init.sql`. Reapply when upgrading from the earlier schema. This removes the legacy transient enrichment cache. Test a restore before release.
2. Provision a separate login through your secret manager. Use the following grants in the dedicated database. Keep this role outside privileged groups.

```sql
CREATE ROLE gloss_runtime LOGIN NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO gloss_runtime;
GRANT SELECT, INSERT, UPDATE ON users, sessions, vaults, vault_records,
  account_libraries, dictionary_cache, usage_quotas, rate_limits TO gloss_runtime;
```

3. Set server variables from [.env.example](.env.example). The production `DATABASE_URL` must use PostgreSQL over TCP with `?sslmode=verify-full` as the only query parameter. Provide any private CA via `NODE_EXTRA_CA_CERTS` at process startup. Use the restricted login. Production startup checks ownership, privileges, server version and forced row security on six tenant tables.
4. Set both public origins to the same HTTPS Studio origin. Register `/v1/auth/google/callback` there with the Google web client. Configure Google credentials, a private 32-byte random session key and exact extension origins. Keep all secrets server-side. Start the service with `NODE_ENV=production npm run start:api` and expose only the reverse proxy. Forward cookies, Origin and Authorization unchanged. Disable caching and request-body logging. Check `/v1/health` and exercise a real authenticated save and recovery on another device.
5. Build clients with `GLOSS_STUDIO_ORIGIN` set to the same HTTPS origin. Verify that the packaged extension ID matches the allow-list. Firefox installation origins can vary. Test the target profile before rollout. Never allow wildcard origins.

## Account protocol

- The web session uses an HttpOnly cookie. `POST /v1/auth/pair` issues a two-minute single-use code. `POST /v1/auth/redeem` exchanges it from an allowed extension origin for a separate revocable bearer. Signing out revokes the current session.
- `GET /v1/library` returns the owner and current encrypted snapshot. `PUT /v1/library` validates the owner, structured envelope and expected version. A new account starts at version zero. Concurrent updates return 409. Studio and the extension use this atomic snapshot to keep practice, words and stats together. The request limit is 16 MiB and the client schema permits up to 10,000 words including removed records.
- The separate records API paginates by exclusive server revision. Use the response cursor while more results are available. Per-account limits are 10,000 records and 16 MiB of ciphertext.
- Every database transaction that touches a tenant table sets a local scope based on a verified subject, token digest or authenticated user ID. The scope expires at transaction end.

Run `npm run test:account` on Linux as a non-root user with Chromium and PostgreSQL server tools available. The private test database ignores `DATABASE_URL`. No live provider credentials are needed.
