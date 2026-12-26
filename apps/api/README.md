# Gloss API (`@gloss/api`) — Phase 4 Backend

This standalone development API serves `/v1`. The current web app and extension still use their existing Google Drive integrations. See [the security review](../../SECURITY.md#security-review-and-fixes) for the controls added in this branch.

- **Database:** PostgreSQL 15+ schema with **FORCE Row-Level Security (RLS)** on every user-owned table ([sql/001_init.sql](sql/001_init.sql)).
- **Auth:** OAuth 2.0 Authorization Code + PKCE (`S256`) + OIDC RS256 JWKS verification + DB-backed **SHA-256 hashed opaque session tokens** with instant server-side revocation (`/v1/auth/*`).
- **E2EE Vault Sync:** Stores only client-side **AES-256-GCM** wrapped key headers (`/v1/vault`) and individual encrypted records with **optimistic version locking** (`409 Conflict` on races, delta sync via `?since=`, eliminates Drive's 4 MB single-file limit & TOCTOU races).
- **Cached Dictionary & Lexical Proxy:** Shared Postgres cache over Free Dictionary → Wiktionary (with required `User-Agent` header) → Datamuse `sp=`/`sl=`, plus `/v1/dictionary/:word/lexical` (`rel_syn`, `rel_ant`, `rel_rhy`, `ml=`).
- **AI Sentence Coach & Phraseology Enrichment:** OpenAI-compatible strict JSON evaluator (`/v1/ai/evaluate-sentence`) and word enrichment (`/v1/ai/enrich`) bounded by per-user daily quotas.
- **Ephemeral Phoneme-Level Speech Assessment:** Azure AI Speech pronunciation assessment proxy (`/v1/speech/assess`) with a 30-second limit and daily quotas. Send a canonical 44-byte WAV header and one mono 16-bit PCM data chunk at 16 kHz, as base64 with MIME type `audio/wav` or `audio/wave`. This is a subset of [Azure short audio formats](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-speech-to-text-short#audio-formats). The API measures samples and rounds up to whole seconds. If sent, `durationSeconds` must match. It clears the decoded buffer on every exit. JavaScript strings and internal transport copies cannot be guaranteed to be wiped.

Use `expectedVersion: 0` to create a vault header or record. Omitting the version on a header also requests creation. Updates must include the version returned by the last successful read or write. On HTTP 409, fetch the current version and resolve the conflict before retrying.

For `POST /v1/ai/enrich`, sending a word alone uses a public dictionary definition and allows reuse of that result. Supplying a definition always uses a private, uncached request against the caller's quota. Reapplying the schema discards legacy enrichment cache entries. Gloss requests `store: false` from the model provider. Verify the provider's data retention terms before enabling this service.

Production requires exact HTTPS values for `GLOSS_API_ORIGIN` and `GLOSS_WEB_ORIGIN`. The optional `GLOSS_EXTENSION_ORIGINS` list accepts only exact `chrome-extension://` and `moz-extension://` origins. Cookie-authenticated writes and login initiation require an allow-listed `Origin`. Network rate limits use the direct peer address. Forwarding headers are ignored, so a deployment behind a proxy shares the proxy's quota and should also enforce per-client limits at the trusted edge.

## Quick Local Run (Memory Store)

```bash
GLOSS_ALLOW_MEMORY_STORE=1 npm run dev --workspace @gloss/api
```

## PostgreSQL setup

1. Apply [sql/001_init.sql](sql/001_init.sql) as the migration owner on PostgreSQL 15+.
2. Use a separate runtime role with `USAGE` on the schema and `SELECT, INSERT, UPDATE` on the application tables. The runtime role must have no administrative, ownership or RLS bypass privileges.
3. Set `DATABASE_URL`, the HTTPS origins and required secrets from [.env.example](.env.example) in the host's secret manager. Start with `NODE_ENV=production npm run start:api` from the repository root. Startup checks that row security is active for all five tenant tables. Memory mode is limited to local development on loopback.

Each transaction starts scoped to a verified Google subject, a session token hash or a tenant ID. Once a live session is resolved, user reads and revocation run under its tenant ID. Scope settings expire when the transaction ends.

Run `npm run test:postgres --workspace @gloss/api` as a non-root user on Linux with PostgreSQL 15+ and `pg_config` installed. The suite creates a disposable, socket-only cluster, applies the migration, runs the HTTP suite under a restricted login role and checks cross-tenant isolation. It never uses `DATABASE_URL`. Provider responses are simulated.
