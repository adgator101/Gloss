-- Gloss Phase 4 Postgres Schema (PostgreSQL 15+)
-- Enforces strict tenant isolation via Row-Level Security (RLS) on every user-owned table.
-- Before querying user-owned tables, the API MUST execute inside a transaction:
--   SELECT set_config('app.current_user_id', $1, true);
-- Personal vocabulary payloads stay encrypted client-side (AES-256-GCM ciphertext).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash BYTEA NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_active_idx ON sessions (expires_at) WHERE revoked_at IS NULL;

-- E2EE key hierarchy header (DEK wrapped with user passphrase KEK + recovery key KEK).
-- Server never sees passphrase, KEK, or unwrapped DEK.
CREATE TABLE IF NOT EXISTS vaults (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  schema_version INTEGER NOT NULL CHECK (schema_version = 1),
  cipher TEXT NOT NULL CHECK (cipher = 'AES-256-GCM'),
  kdf_params JSONB NOT NULL,
  passphrase_wrap JSONB NOT NULL,
  recovery_wrap JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- An existing header counts as the first version when upgrading a development DB.
ALTER TABLE vaults ADD COLUMN IF NOT EXISTS version BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1);

-- Individual E2EE records eliminate Drive's 4 MB single-file bottleneck and TOCTOU races.
CREATE TABLE IF NOT EXISTS vault_records (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  record_id TEXT NOT NULL CHECK (char_length(record_id) BETWEEN 1 AND 128),
  record_type TEXT NOT NULL CHECK (record_type IN ('word', 'practice', 'stats', 'deck', 'settings')),
  version BIGINT NOT NULL CHECK (version >= 1),
  iv TEXT NOT NULL CHECK (char_length(iv) = 16),
  ciphertext TEXT NOT NULL CHECK (char_length(ciphertext) >= 24),
  deleted BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at_ms BIGINT NOT NULL CHECK (updated_at_ms >= 0),
  PRIMARY KEY (user_id, record_id)
);

CREATE INDEX IF NOT EXISTS vault_records_delta_idx
  ON vault_records (user_id, updated_at_ms DESC);

-- Only verified, exact public entries can be reused. Legacy rows are queued for cleanup.
CREATE TABLE IF NOT EXISTS dictionary_cache (
  word_key TEXT PRIMARY KEY CHECK (char_length(word_key) BETWEEN 1 AND 120),
  source TEXT NOT NULL CHECK (source IN ('free-dictionary', 'wiktionary', 'datamuse', 'not-found')),
  entry_json JSONB NOT NULL,
  lexical_json JSONB,
  expires_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Discard the legacy transient cache. Entries could contain personal definitions.
ALTER TABLE dictionary_cache ADD COLUMN IF NOT EXISTS public_enrichment_json JSONB;
ALTER TABLE dictionary_cache DROP COLUMN IF EXISTS enrichment_json;
ALTER TABLE dictionary_cache ADD COLUMN IF NOT EXISTS public_entry BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS dictionary_cache_unverified_idx ON dictionary_cache (word_key) WHERE NOT public_entry;

CREATE INDEX IF NOT EXISTS dictionary_cache_expiry_idx ON dictionary_cache (expires_at);

-- Per-user daily quotas for paid AI sentence checks & ephemeral speech assessment.
CREATE TABLE IF NOT EXISTS usage_quotas (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day DATE NOT NULL,
  ai_checks INTEGER NOT NULL DEFAULT 0 CHECK (ai_checks >= 0),
  speech_seconds INTEGER NOT NULL DEFAULT 0 CHECK (speech_seconds >= 0),
  PRIMARY KEY (user_id, day)
);

-- Shared sliding/fixed-window rate limit buckets (multi-instance safe).
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL CHECK (count >= 0),
  reset_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS rate_limits_reset_idx ON rate_limits (reset_at);

-- Enable and FORCE Row-Level Security on every user-owned table.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE vaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE vaults FORCE ROW LEVEL SECURITY;
ALTER TABLE vault_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE vault_records FORCE ROW LEVEL SECURITY;
ALTER TABLE usage_quotas ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_quotas FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_self ON users;
CREATE POLICY users_self ON users
  USING (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

DROP POLICY IF EXISTS sessions_self ON sessions;
CREATE POLICY sessions_self ON sessions
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

DROP POLICY IF EXISTS vaults_self ON vaults;
CREATE POLICY vaults_self ON vaults
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

DROP POLICY IF EXISTS vault_records_self ON vault_records;
CREATE POLICY vault_records_self ON vault_records
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

DROP POLICY IF EXISTS usage_quotas_self ON usage_quotas;
CREATE POLICY usage_quotas_self ON usage_quotas
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

-- Authentication starts before a tenant UUID is known. For the login transaction,
-- permit only the identity already verified by the OIDC callback. A session lookup
-- can read just the row matching the hash of the presented opaque token.
DROP POLICY IF EXISTS users_login_read ON users;
CREATE POLICY users_login_read ON users FOR SELECT
  USING (NULLIF(current_setting('app.current_user_id', true), '') IS NULL
    AND google_sub = NULLIF(current_setting('app.google_sub', true), ''));

DROP POLICY IF EXISTS users_login_create ON users;
CREATE POLICY users_login_create ON users FOR INSERT
  WITH CHECK (NULLIF(current_setting('app.current_user_id', true), '') IS NULL
    AND google_sub = NULLIF(current_setting('app.google_sub', true), ''));

DROP POLICY IF EXISTS users_login_update ON users;
CREATE POLICY users_login_update ON users FOR UPDATE
  USING (NULLIF(current_setting('app.current_user_id', true), '') IS NULL
    AND google_sub = NULLIF(current_setting('app.google_sub', true), ''));

DROP POLICY IF EXISTS sessions_resolve ON sessions;
CREATE POLICY sessions_resolve ON sessions FOR SELECT
  USING (NULLIF(current_setting('app.current_user_id', true), '') IS NULL
    AND token_hash = decode(NULLIF(current_setting('app.session_hash', true), ''), 'hex'));

-- The versioned envelope contains an encrypted index or an older full snapshot.
-- Updates commit together with their dependent records.
CREATE TABLE IF NOT EXISTS account_libraries (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version BIGINT NOT NULL CHECK(version > 0),
  envelope TEXT NOT NULL CHECK(octet_length(envelope) BETWEEN 100 AND 16777216),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE account_libraries ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_libraries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS account_libraries_self ON account_libraries;
CREATE POLICY account_libraries_self ON account_libraries
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

-- Existing records get a cursor during migration. Writers serialize on the user
-- row before allocating a new value so a later cursor cannot commit first.
ALTER TABLE vault_records ADD COLUMN IF NOT EXISTS revision BIGINT GENERATED ALWAYS AS IDENTITY;
CREATE INDEX IF NOT EXISTS vault_records_revision_idx ON vault_records(user_id, revision);

-- Older accounts retain their original envelope until an unlocked client
-- commits the first index and all of its rows in the same transaction.
-- Usage is updated from the rows actually removed and added, under the same
-- version lock. A small change never needs to scan all of an account's rows.
ALTER TABLE account_libraries
  ADD COLUMN IF NOT EXISTS partitioned BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS word_count INTEGER NOT NULL DEFAULT 0 CHECK (word_count BETWEEN 0 AND 10000),
  ADD COLUMN IF NOT EXISTS session_count INTEGER NOT NULL DEFAULT 0 CHECK (session_count BETWEEN 0 AND 250),
  ADD COLUMN IF NOT EXISTS day_count INTEGER NOT NULL DEFAULT 0 CHECK (day_count BETWEEN 0 AND 371),
  ADD COLUMN IF NOT EXISTS stats_count INTEGER NOT NULL DEFAULT 0 CHECK (stats_count BETWEEN 0 AND 1),
  ADD COLUMN IF NOT EXISTS entry_bytes INTEGER NOT NULL DEFAULT 0 CHECK (entry_bytes BETWEEN 0 AND 16777216);

CREATE TABLE IF NOT EXISTS library_entries (
  user_id UUID NOT NULL REFERENCES account_libraries(user_id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  created_version BIGINT NOT NULL CHECK (created_version > 0),
  iv TEXT NOT NULL CHECK (char_length(iv) = 16),
  ciphertext TEXT NOT NULL CHECK (octet_length(ciphertext) BETWEEN 24 AND 16777216),
  PRIMARY KEY (user_id, kind, iv)
) PARTITION BY LIST (kind);

CREATE TABLE IF NOT EXISTS library_words PARTITION OF library_entries FOR VALUES IN ('word');
CREATE TABLE IF NOT EXISTS library_practice_sessions PARTITION OF library_entries FOR VALUES IN ('session');
CREATE TABLE IF NOT EXISTS library_activity_days PARTITION OF library_entries FOR VALUES IN ('day');
CREATE TABLE IF NOT EXISTS library_stats PARTITION OF library_entries FOR VALUES IN ('stats');

CREATE INDEX IF NOT EXISTS library_entries_changes_idx ON library_entries(user_id, created_version);

ALTER TABLE library_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS library_entries_self ON library_entries;
CREATE POLICY library_entries_self ON library_entries
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

-- Only access rows via the parent. Direct access to any partition denies all.
ALTER TABLE library_words ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_words FORCE ROW LEVEL SECURITY;
ALTER TABLE library_practice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_practice_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE library_activity_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_activity_days FORCE ROW LEVEL SECURITY;
ALTER TABLE library_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_stats FORCE ROW LEVEL SECURITY;
