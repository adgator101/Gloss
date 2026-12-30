-- Apply after creating the dedicated runtime login. No direct partition access.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO gloss_runtime;
GRANT SELECT, INSERT, UPDATE ON users, sessions, vaults, vault_records,
  account_libraries, dictionary_cache, usage_quotas, rate_limits TO gloss_runtime;
GRANT DELETE ON dictionary_cache, rate_limits TO gloss_runtime;
GRANT SELECT, INSERT, DELETE ON library_entries TO gloss_runtime;

-- Older local builds granted writes to every table.
REVOKE UPDATE ON library_entries FROM gloss_runtime;
REVOKE ALL ON library_words, library_practice_sessions,
  library_activity_days, library_stats FROM gloss_runtime;
