# Gloss API (`@gloss/api`) — Phase 4 Backend

Hardened backend service for Gloss Studio & the Gloss browser extension:

- **Database:** PostgreSQL 15+ schema with **FORCE Row-Level Security (RLS)** on every user-owned table ([sql/001_init.sql](sql/001_init.sql)).
- **Auth:** OAuth 2.0 Authorization Code + PKCE (`S256`) + OIDC RS256 JWKS verification + DB-backed **SHA-256 hashed opaque session tokens** with instant server-side revocation (`/v1/auth/*`).
- **E2EE Vault Sync:** Stores only client-side **AES-256-GCM** wrapped key headers (`/v1/vault`) and individual encrypted records with **optimistic version locking** (`409 Conflict` on races, delta sync via `?since=`, eliminates Drive's 4 MB single-file limit & TOCTOU races).
- **Cached Dictionary & Lexical Proxy:** Shared Postgres cache over Free Dictionary → Wiktionary (with required `User-Agent` header) → Datamuse `sp=`/`sl=`, plus `/v1/dictionary/:word/lexical` (`rel_syn`, `rel_ant`, `rel_rhy`, `ml=`).
- **AI Sentence Coach & Phraseology Enrichment:** OpenAI-compatible strict JSON evaluator (`/v1/ai/evaluate-sentence`) and globally cached word enrichment (`/v1/ai/enrich`) bounded by per-user daily quotas.
- **Ephemeral Phoneme-Level Speech Assessment:** Azure AI Speech pronunciation assessment proxy (`/v1/speech/assess`) with strict 2 MiB / 30s limits, MIME validation, zero server-side audio persistence, buffer zeroing, and daily seconds quotas.

## Quick Local Run (Memory Store)

```bash
GLOSS_ALLOW_MEMORY_STORE=1 npm run dev --workspace @gloss/api
```

## Production Postgres Wiring

1. Apply [sql/001_init.sql](sql/001_init.sql) to your Supabase / Neon / Postgres 15+ database.
2. Install `pg` (and `@types/pg`) in `@gloss/api` when online.
3. Pass `new PostgresApiStore(new Pool({ connectionString: process.env.DATABASE_URL }))` to `createApiHandler` in `src/index.ts`.
4. Set all env vars listed in `.env.example` via your host's secrets manager (never commit `.env`).
