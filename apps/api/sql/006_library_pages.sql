ALTER TABLE account_libraries
  ADD COLUMN key_header text CHECK (octet_length(key_header) BETWEEN 100 AND 4096),
  ADD COLUMN page_count integer NOT NULL DEFAULT 0 CHECK (page_count BETWEEN 0 AND 128),
  ADD COLUMN history_count integer NOT NULL DEFAULT 0 CHECK (history_count BETWEEN 0 AND 500);

CREATE TABLE library_index_pages PARTITION OF library_entries FOR VALUES IN ('page');
CREATE TABLE library_lookup_history PARTITION OF library_entries FOR VALUES IN ('history');
ALTER TABLE library_index_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_index_pages FORCE ROW LEVEL SECURITY;
ALTER TABLE library_lookup_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_lookup_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON library_index_pages, library_lookup_history FROM gloss_runtime;
