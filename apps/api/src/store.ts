import { randomUUID } from 'node:crypto';
import type { DictionaryEntry } from '@gloss/core/wordType';

import {
  AccountLimitError,
  applyMemoryPatch,
  readLibrary,
  writeLibrary,
  type LibraryRow,
} from './libraryStore.ts';
import type { LibraryPatch, LibraryRecord } from '@gloss/core/libraryRecords';
export { AccountLimitError, type LibraryRow } from './libraryStore.ts';

export type RecordType = 'word' | 'practice' | 'stats' | 'deck' | 'settings';

export interface UserRow {
  id: string;
  googleSub: string;
  email: string;
}

export interface SessionRow {
  id: string;
  userId: string;
  tokenHash: Uint8Array;
  expiresAt: number;
  revokedAt: number | null;
}

export interface VaultHeaderRow {
  version: number;
  userId: string;
  schemaVersion: 1;
  cipher: 'AES-256-GCM';
  kdfParams: { name: string; iterations: number; salt: string };
  passphraseWrap: { iv: string; ciphertext: string };
  recoveryWrap: { iv: string; ciphertext: string };
  updatedAt: number;
}

export const RECORD_PAGE_SIZE = 20;
const RECORD_LIMIT = 10_000;
const BYTE_LIMIT = 16 * 1024 * 1024;
export interface VaultRecordRow {
  revision?: number;
  userId: string;
  recordId: string;
  recordType: RecordType;
  version: number;
  iv: string;
  ciphertext: string;
  deleted: boolean;
  updatedAtMs: number;
}

export interface LexicalData {
  word: string;
  synonyms: string[];
  antonyms: string[];
  rhymes: string[];
  relatedConcepts: string[];
}

export interface PhraseologyEnrichment {
  word: string;
  cefrLevel: string;
  register: string;
  collocations: string[];
  idioms: string[];
  wordFamily: string[];
  speakingPrompt: string;
}

export interface DictionaryCacheRow {
  wordKey: string;
  source: 'free-dictionary' | 'wiktionary' | 'datamuse';
  entryJson: DictionaryEntry[];
  lexicalJson: LexicalData | null;
  enrichmentJson: PhraseologyEnrichment | null;
  expiresAt: number;
}

export interface PutRecordResult {
  ok: boolean;
  record: VaultRecordRow;
}

export interface ApiStore {
  getLibraryVersion(userId: string): Promise<number | null>;
  getLibrary(userId: string, since?: number): Promise<LibraryRow | null>;
  putLibrary(
    userId: string,
    expected: number,
    envelope: string,
    patch?: LibraryPatch,
  ): Promise<number | null>;
  consumePairing(hash: Uint8Array, now: number): Promise<string | null>;
  upsertGoogleUser(googleSub: string, email: string): Promise<UserRow>;
  getUserById(userId: string): Promise<UserRow | null>;
  createSession(userId: string, tokenHash: Uint8Array, expiresAt: number): Promise<SessionRow>;
  getActiveSessionByHash(
    tokenHash: Uint8Array,
    now?: number,
  ): Promise<{ session: SessionRow; user: UserRow } | null>;
  revokeSessionByHash(tokenHash: Uint8Array, now?: number): Promise<void>;
  getVault(userId: string): Promise<VaultHeaderRow | null>;
  putVault(
    vault: Omit<VaultHeaderRow, 'version'>,
    expectedVersion: number,
  ): Promise<VaultHeaderRow | null>;
  listRecords(
    userId: string,
    opts?: { after?: number; recordType?: RecordType },
  ): Promise<VaultRecordRow[]>;
  putRecord(
    userId: string,
    input: {
      recordId: string;
      recordType: RecordType;
      expectedVersion: number;
      iv: string;
      ciphertext: string;
      deleted: boolean;
      updatedAtMs: number;
    },
  ): Promise<PutRecordResult>;
  getDictionaryCache(wordKey: string, now?: number): Promise<DictionaryCacheRow | null>;
  putDictionaryCache(row: DictionaryCacheRow): Promise<void>;
  patchDictionaryLexical(wordKey: string, lexical: LexicalData): Promise<void>;
  patchDictionaryEnrichment(wordKey: string, enrichment: PhraseologyEnrichment): Promise<void>;
  consumeAiQuota(
    userId: string,
    day: string,
    limit: number,
  ): Promise<{ allowed: boolean; used: number }>;
  consumeSpeechQuota(
    userId: string,
    day: string,
    seconds: number,
    limit: number,
  ): Promise<{ allowed: boolean; used: number }>;
  consumeRateLimit(
    bucketKey: string,
    limit: number,
    windowMs: number,
    now?: number,
  ): Promise<{ allowed: boolean; remaining: number; resetAt: number }>;
}

const MAX_RATE_BUCKETS = 10_000;

export class MemoryApiStore implements ApiStore {
  private createdVersions = new WeakMap<LibraryRecord, number>();
  private libraries = new Map<string, LibraryRow>();
  private cursor = 0;
  async getLibraryVersion(userId: string) {
    return this.libraries.get(userId)?.version ?? null;
  }
  async getLibrary(userId: string, since = 0) {
    const current = this.libraries.get(userId);
    if (!current?.records || !since) return current ?? null;
    return {
      ...current,
      records: current.records.filter((row) => (this.createdVersions.get(row) ?? 0) > since),
    };
  }
  async putLibrary(userId: string, expected: number, envelope: string, patch?: LibraryPatch) {
    const current = this.libraries.get(userId);
    if ((current?.version ?? 0) !== expected || (current?.records && !patch)) return null;
    const next: LibraryRow = { envelope, version: expected + 1 };
    if (patch) {
      next.records = applyMemoryPatch(current, envelope, patch);
      for (const row of patch.insert) this.createdVersions.set(row, next.version);
    }
    this.libraries.set(userId, next);
    return expected + 1;
  }
  async consumePairing(hash: Uint8Array, now: number) {
    const item = this.sessions.get(this.hashKey(hash));
    if (!item || item.revokedAt !== null || item.expiresAt <= now) return null;
    item.revokedAt = now;
    return item.userId;
  }
  private usersBySub = new Map<string, UserRow>();
  private usersById = new Map<string, UserRow>();
  private sessions = new Map<string, SessionRow>();
  private vaults = new Map<string, VaultHeaderRow>();
  private records = new Map<string, VaultRecordRow>();
  private dictionary = new Map<string, DictionaryCacheRow>();
  private quotas = new Map<string, { aiChecks: number; speechSeconds: number }>();
  private rateBuckets = new Map<string, { count: number; resetAt: number }>();

  private hashKey(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64url');
  }

  private recordKey(userId: string, recordId: string): string {
    return `${userId}:${recordId}`;
  }

  async upsertGoogleUser(googleSub: string, email: string): Promise<UserRow> {
    const existing = this.usersBySub.get(googleSub);
    if (existing) {
      const updated = { ...existing, email };
      this.usersBySub.set(googleSub, updated);
      this.usersById.set(existing.id, updated);
      return updated;
    }
    const created: UserRow = { id: randomUUID(), googleSub, email };
    this.usersBySub.set(googleSub, created);
    this.usersById.set(created.id, created);
    return created;
  }

  async getUserById(userId: string): Promise<UserRow | null> {
    return this.usersById.get(userId) ?? null;
  }

  async createSession(
    userId: string,
    tokenHash: Uint8Array,
    expiresAt: number,
  ): Promise<SessionRow> {
    const row: SessionRow = {
      id: randomUUID(),
      userId,
      tokenHash: new Uint8Array(tokenHash),
      expiresAt,
      revokedAt: null,
    };
    this.sessions.set(this.hashKey(tokenHash), row);
    return row;
  }

  async getActiveSessionByHash(tokenHash: Uint8Array, now = Date.now()) {
    const session = this.sessions.get(this.hashKey(tokenHash));
    if (!session || session.revokedAt !== null || session.expiresAt <= now) return null;
    const user = this.usersById.get(session.userId);
    if (!user) return null;
    return { session, user };
  }

  async revokeSessionByHash(tokenHash: Uint8Array, now = Date.now()): Promise<void> {
    const key = this.hashKey(tokenHash);
    const session = this.sessions.get(key);
    if (session && session.revokedAt === null) {
      this.sessions.set(key, { ...session, revokedAt: now });
    }
  }

  async getVault(userId: string): Promise<VaultHeaderRow | null> {
    return this.vaults.get(userId) ?? null;
  }

  async putVault(
    vault: Omit<VaultHeaderRow, 'version'>,
    expectedVersion: number,
  ): Promise<VaultHeaderRow | null> {
    const version = this.vaults.get(vault.userId)?.version ?? 0;
    if (version !== expectedVersion) return null;
    const saved = { ...vault, version: version + 1 };
    this.vaults.set(vault.userId, saved);
    return { ...saved };
  }

  async listRecords(
    userId: string,
    opts?: { after?: number; recordType?: RecordType },
  ): Promise<VaultRecordRow[]> {
    const out: VaultRecordRow[] = [];
    for (const row of this.records.values()) {
      if (row.userId !== userId) continue;
      if (opts?.recordType && row.recordType !== opts.recordType) continue;
      if (opts?.after !== undefined && (row.revision ?? 0) <= opts.after) continue;
      out.push({ ...row });
    }
    return out.sort((a, b) => a.revision! - b.revision!).slice(0, RECORD_PAGE_SIZE + 1);
  }

  async putRecord(
    userId: string,
    input: {
      recordId: string;
      recordType: RecordType;
      expectedVersion: number;
      iv: string;
      ciphertext: string;
      deleted: boolean;
      updatedAtMs: number;
    },
  ): Promise<PutRecordResult> {
    const key = this.recordKey(userId, input.recordId);
    const existing = this.records.get(key);
    const currentVersion = existing?.version ?? 0;
    if (currentVersion !== input.expectedVersion) {
      return {
        ok: false,
        record: existing ?? {
          userId,
          recordId: input.recordId,
          recordType: input.recordType,
          version: 0,
          iv: '',
          ciphertext: '',
          deleted: false,
          updatedAtMs: 0,
        },
      };
    }
    const others = Array.from(this.records.values()).filter(
      (row) => row.userId === userId && row.recordId !== input.recordId,
    );
    if (
      others.length >= RECORD_LIMIT ||
      others.reduce((n, r) => n + r.ciphertext.length, input.ciphertext.length) > BYTE_LIMIT
    )
      throw new AccountLimitError();
    const next: VaultRecordRow = {
      revision: ++this.cursor,
      userId,
      recordId: input.recordId,
      recordType: input.recordType,
      version: currentVersion + 1,
      iv: input.iv,
      ciphertext: input.ciphertext,
      deleted: input.deleted,
      updatedAtMs: input.updatedAtMs,
    };
    this.records.set(key, next);
    return { ok: true, record: { ...next } };
  }

  async getDictionaryCache(wordKey: string, now = Date.now()): Promise<DictionaryCacheRow | null> {
    const row = this.dictionary.get(wordKey);
    if (!row || row.expiresAt <= now) {
      if (row) this.dictionary.delete(wordKey);
      return null;
    }
    return row;
  }

  async putDictionaryCache(row: DictionaryCacheRow): Promise<void> {
    this.dictionary.set(row.wordKey, row);
  }

  async patchDictionaryLexical(wordKey: string, lexical: LexicalData): Promise<void> {
    const row = this.dictionary.get(wordKey);
    if (row) this.dictionary.set(wordKey, { ...row, lexicalJson: lexical });
  }

  async patchDictionaryEnrichment(
    wordKey: string,
    enrichment: PhraseologyEnrichment,
  ): Promise<void> {
    const row = this.dictionary.get(wordKey);
    if (row) this.dictionary.set(wordKey, { ...row, enrichmentJson: enrichment });
  }

  async consumeAiQuota(userId: string, day: string, limit: number) {
    const key = `${userId}:${day}`;
    const current = this.quotas.get(key) ?? { aiChecks: 0, speechSeconds: 0 };
    if (current.aiChecks >= limit) return { allowed: false, used: current.aiChecks };
    current.aiChecks += 1;
    this.quotas.set(key, current);
    return { allowed: true, used: current.aiChecks };
  }

  async consumeSpeechQuota(userId: string, day: string, seconds: number, limit: number) {
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > limit) {
      return { allowed: false, used: 0 };
    }
    const key = `${userId}:${day}`;
    const current = this.quotas.get(key) ?? { aiChecks: 0, speechSeconds: 0 };
    if (current.speechSeconds + seconds > limit)
      return { allowed: false, used: current.speechSeconds };
    current.speechSeconds += seconds;
    this.quotas.set(key, current);
    return { allowed: true, used: current.speechSeconds };
  }

  async consumeRateLimit(bucketKey: string, limit: number, windowMs: number, now = Date.now()) {
    const current = this.rateBuckets.get(bucketKey);
    if (current && current.resetAt > now) {
      if (current.count >= limit) {
        return { allowed: false, remaining: 0, resetAt: current.resetAt };
      }
      current.count += 1;
      this.rateBuckets.delete(bucketKey);
      this.rateBuckets.set(bucketKey, current);
      return { allowed: true, remaining: limit - current.count, resetAt: current.resetAt };
    }
    for (const [k, v] of this.rateBuckets) if (v.resetAt <= now) this.rateBuckets.delete(k);
    while (this.rateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldest = this.rateBuckets.keys().next().value;
      if (oldest === undefined) break;
      this.rateBuckets.delete(oldest);
    }
    const resetAt = now + windowMs;
    this.rateBuckets.set(bucketKey, { count: 1, resetAt });
    return { allowed: true, remaining: limit - 1, resetAt };
  }
}

export interface SqlClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Row[]; rowCount: number | null }>;
}

export interface SqlPool {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Row[]; rowCount: number | null }>;
  connect(): Promise<SqlClient & { release(destroy?: boolean): void }>;
}

/**
 * Production Postgres adapter compatible with `pg.Pool` (or Neon / Supabase pools).
 * Sets `app.current_user_id` inside every user-scoped transaction so PostgreSQL
 * FORCE ROW LEVEL SECURITY enforces tenant isolation at the database layer.
 */
export class PostgresApiStore implements ApiStore {
  private readonly pool: SqlPool;

  constructor(pool: SqlPool) {
    this.pool = pool;
  }

  async checkRowSecurity(): Promise<void> {
    const result = await this.pool.query<{ active: boolean }>(
      `SELECT bool_and(row_security_active(c.oid) AND c.relforcerowsecurity
           AND NOT pg_has_role(current_user,c.relowner,'MEMBER'))
           AND NOT EXISTS (SELECT FROM pg_roles r WHERE pg_has_role(current_user,r.oid,'MEMBER')
             AND (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls))
           AND NOT has_schema_privilege(current_user,'public','CREATE')
           AND current_setting('server_version_num')::int >= 150000 AS active
       FROM unnest(ARRAY['users','sessions','vaults','vault_records','usage_quotas','account_libraries',
          'library_entries','library_words','library_practice_sessions','library_activity_days','library_stats']) t(name)
       JOIN pg_class c ON c.oid=t.name::regclass`,
    );
    if (!result.rows[0]?.active) {
      throw new Error('Refusing to start without active row security on every user-owned table.');
    }
  }

  // Polls and account inspection only need the revision. Keep the potentially
  // multi-megabyte envelope out of the query result and the Node process.
  async getLibraryVersion(userId: string) {
    return this.withTenant(userId, async (client) => {
      const { rows } = await client.query<{ version: string }>(
        'SELECT version FROM account_libraries WHERE user_id=$1',
        [userId],
      );
      return rows[0] ? Number(rows[0].version) : null;
    });
  }

  async getLibrary(userId: string, since = 0) {
    return this.withTenant(userId, (client) => readLibrary(client, userId, since));
  }

  async putLibrary(userId: string, expected: number, envelope: string, patch?: LibraryPatch) {
    return this.withTenant(userId, (client) =>
      writeLibrary(client, userId, expected, envelope, patch),
    );
  }

  async consumePairing(hash: Uint8Array, now: number) {
    return this.withSession(hash, now, async (client, session) => {
      const result = await client.query(
        'UPDATE sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL AND expires_at>now()',
        [session.id],
      );
      return result.rowCount === 1 ? session.userId : null;
    });
  }

  private withTenant<T>(userId: string, fn: (client: SqlClient) => Promise<T>): Promise<T> {
    return this.withScope('app.current_user_id', userId, fn);
  }

  private async withScope<T>(
    setting: 'app.current_user_id' | 'app.google_sub' | 'app.session_hash',
    value: string,
    fn: (client: SqlClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    let discard = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', [setting, value]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // A connection with unresolved tenant state must never return to the pool.
        discard = true;
      }
      throw err;
    } finally {
      client.release(discard);
    }
  }

  async upsertGoogleUser(googleSub: string, email: string): Promise<UserRow> {
    return this.withScope('app.google_sub', googleSub, async (client) => {
      const res = await client.query<{ id: string; google_sub: string; email: string }>(
        `INSERT INTO users (google_sub, email)
         VALUES ($1, $2)
         ON CONFLICT (google_sub) DO UPDATE SET email = EXCLUDED.email, updated_at = NOW()
         RETURNING id, google_sub, email`,
        [googleSub, email],
      );
      const r = res.rows[0];
      return { id: r.id, googleSub: r.google_sub, email: r.email };
    });
  }

  async getUserById(userId: string): Promise<UserRow | null> {
    return this.withTenant(userId, async (client) => {
      const res = await client.query<{ id: string; google_sub: string; email: string }>(
        'SELECT id, google_sub, email FROM users WHERE id = $1',
        [userId],
      );
      const r = res.rows[0];
      return r ? { id: r.id, googleSub: r.google_sub, email: r.email } : null;
    });
  }

  async createSession(
    userId: string,
    tokenHash: Uint8Array,
    expiresAt: number,
  ): Promise<SessionRow> {
    return this.withTenant(userId, async (client) => {
      const res = await client.query<{ id: string }>(
        `INSERT INTO sessions (user_id, token_hash, expires_at)
         VALUES ($1, $2, to_timestamp($3 / 1000.0))
         RETURNING id`,
        [userId, Buffer.from(tokenHash), expiresAt],
      );
      return { id: res.rows[0].id, userId, tokenHash, expiresAt, revokedAt: null };
    });
  }

  private withSession<T>(
    tokenHash: Uint8Array,
    now: number,
    fn: (client: SqlClient, session: SessionRow) => Promise<T>,
  ): Promise<T | null> {
    const hash = Buffer.from(tokenHash);
    return this.withScope('app.session_hash', hash.toString('hex'), async (client) => {
      const res = await client.query<{ id: string; user_id: string; expires_at: Date }>(
        `SELECT id, user_id, expires_at FROM sessions
         WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > to_timestamp($2 / 1000.0)`,
        [hash, now],
      );
      const row = res.rows[0];
      if (!row) return null;
      await client.query("SELECT set_config('app.current_user_id', $1, true)", [row.user_id]);
      return fn(client, {
        id: row.id,
        userId: row.user_id,
        tokenHash,
        expiresAt: row.expires_at.getTime(),
        revokedAt: null,
      });
    });
  }

  async getActiveSessionByHash(tokenHash: Uint8Array, now = Date.now()) {
    return this.withSession(tokenHash, now, async (client, session) => {
      const res = await client.query<{ google_sub: string; email: string }>(
        'SELECT google_sub, email FROM users WHERE id = $1',
        [session.userId],
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        session,
        user: { id: session.userId, googleSub: row.google_sub, email: row.email },
      };
    });
  }

  async revokeSessionByHash(tokenHash: Uint8Array, now = Date.now()): Promise<void> {
    await this.withSession(tokenHash, now, async (client, session) => {
      await client.query(
        `UPDATE sessions SET revoked_at = to_timestamp($3 / 1000.0)
         WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [session.id, session.userId, now],
      );
    });
  }

  async getVault(userId: string): Promise<VaultHeaderRow | null> {
    return this.withTenant(userId, async (client) => {
      const res = await client.query<{
        user_id: string;
        version: string;
        schema_version: 1;
        cipher: 'AES-256-GCM';
        kdf_params: VaultHeaderRow['kdfParams'];
        passphrase_wrap: VaultHeaderRow['passphraseWrap'];
        recovery_wrap: VaultHeaderRow['recoveryWrap'];
        updated_at: Date;
      }>('SELECT * FROM vaults WHERE user_id = $1', [userId]);
      const r = res.rows[0];
      if (!r) return null;
      return {
        userId: r.user_id,
        version: Number(r.version),
        schemaVersion: r.schema_version,
        cipher: r.cipher,
        kdfParams: r.kdf_params,
        passphraseWrap: r.passphrase_wrap,
        recoveryWrap: r.recovery_wrap,
        updatedAt: r.updated_at.getTime(),
      };
    });
  }

  async putVault(
    vault: Omit<VaultHeaderRow, 'version'>,
    expectedVersion: number,
  ): Promise<VaultHeaderRow | null> {
    return this.withTenant(vault.userId, async (client) => {
      const values = [
        vault.userId,
        vault.schemaVersion,
        vault.cipher,
        JSON.stringify(vault.kdfParams),
        JSON.stringify(vault.passphraseWrap),
        JSON.stringify(vault.recoveryWrap),
        vault.updatedAt,
      ];
      const created = expectedVersion === 0;
      const result = await client.query<{ version: string }>(
        created
          ? `INSERT INTO vaults (user_id, schema_version, cipher, kdf_params, passphrase_wrap, recovery_wrap, updated_at)
             VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, to_timestamp($7 / 1000.0))
             ON CONFLICT (user_id) DO NOTHING RETURNING version`
          : `UPDATE vaults SET schema_version = $2, cipher = $3, kdf_params = $4::jsonb,
             passphrase_wrap = $5::jsonb, recovery_wrap = $6::jsonb,
             updated_at = to_timestamp($7 / 1000.0), version = version + 1
             WHERE user_id = $1 AND version = $8 RETURNING version`,
        created ? values : [...values, expectedVersion],
      );
      return result.rows[0] ? { ...vault, version: Number(result.rows[0].version) } : null;
    });
  }

  async listRecords(
    userId: string,
    opts?: { after?: number; recordType?: RecordType },
  ): Promise<VaultRecordRow[]> {
    return this.withTenant(userId, async (client) => {
      const clauses = ['user_id = $1'];
      const values: unknown[] = [userId];
      if (opts?.recordType) {
        values.push(opts.recordType);
        clauses.push(`record_type = $${values.length}`);
      }
      if (opts?.after !== undefined) {
        values.push(opts.after);
        clauses.push(`revision > $${values.length}`);
      }
      const res = await client.query<{
        user_id: string;
        record_id: string;
        record_type: RecordType;
        version: string;
        iv: string;
        ciphertext: string;
        deleted: boolean;
        updated_at_ms: string;
        revision: string;
      }>(
        `SELECT user_id, record_id, record_type, version, iv, ciphertext, deleted, updated_at_ms, revision
         FROM vault_records
         WHERE ${clauses.join(' AND ')}
         ORDER BY revision LIMIT ${RECORD_PAGE_SIZE + 1}`,
        values,
      );
      return res.rows.map((r) => ({
        userId: r.user_id,
        recordId: r.record_id,
        recordType: r.record_type,
        version: Number(r.version),
        iv: r.iv,
        ciphertext: r.ciphertext,
        deleted: r.deleted,
        updatedAtMs: Number(r.updated_at_ms),
        revision: Number(r.revision),
      }));
    });
  }

  async putRecord(
    userId: string,
    input: {
      recordId: string;
      recordType: RecordType;
      expectedVersion: number;
      iv: string;
      ciphertext: string;
      deleted: boolean;
      updatedAtMs: number;
    },
  ): Promise<PutRecordResult> {
    return this.withTenant(userId, async (client) => {
      await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [userId]);
      const { rows } = await client.query<{ count: string; bytes: string }>(
        'SELECT count(*),coalesce(sum(octet_length(ciphertext)),0) bytes FROM vault_records WHERE user_id=$1 AND record_id<>$2',
        [userId, input.recordId],
      );
      if (
        Number(rows[0].count) >= RECORD_LIMIT ||
        Number(rows[0].bytes) + Buffer.byteLength(input.ciphertext) > BYTE_LIMIT
      )
        throw new AccountLimitError();
      if (input.expectedVersion === 0) {
        const inserted = await client.query<{ version: string }>(
          `INSERT INTO vault_records (user_id, record_id, record_type, version, iv, ciphertext, deleted, updated_at_ms)
           VALUES ($1, $2, $3, 1, $4, $5, $6, $7)
           ON CONFLICT (user_id, record_id) DO NOTHING
           RETURNING version`,
          [
            userId,
            input.recordId,
            input.recordType,
            input.iv,
            input.ciphertext,
            input.deleted,
            input.updatedAtMs,
          ],
        );
        if (inserted.rowCount === 1) {
          return { ok: true, record: { userId, ...input, version: 1 } };
        }
      } else {
        const updated = await client.query<{ version: string }>(
          `UPDATE vault_records
           SET revision=DEFAULT, record_type = $3, version = version + 1, iv = $4, ciphertext = $5, deleted = $6, updated_at_ms = $7
           WHERE user_id = $1 AND record_id = $2 AND version = $8
           RETURNING version`,
          [
            userId,
            input.recordId,
            input.recordType,
            input.iv,
            input.ciphertext,
            input.deleted,
            input.updatedAtMs,
            input.expectedVersion,
          ],
        );
        if (updated.rowCount === 1) {
          return {
            ok: true,
            record: { userId, ...input, version: Number(updated.rows[0].version) },
          };
        }
      }

      const existingRes = await client.query<{
        user_id: string;
        record_id: string;
        record_type: RecordType;
        version: string;
        iv: string;
        ciphertext: string;
        deleted: boolean;
        updated_at_ms: string;
        revision: string;
      }>('SELECT * FROM vault_records WHERE user_id = $1 AND record_id = $2', [
        userId,
        input.recordId,
      ]);
      const r = existingRes.rows[0];
      return {
        ok: false,
        record: r
          ? {
              userId: r.user_id,
              recordId: r.record_id,
              recordType: r.record_type,
              version: Number(r.version),
              iv: r.iv,
              ciphertext: r.ciphertext,
              deleted: r.deleted,
              updatedAtMs: Number(r.updated_at_ms),
              revision: Number(r.revision),
            }
          : { userId, ...input, version: 0 },
      };
    });
  }

  async getDictionaryCache(wordKey: string, now = Date.now()): Promise<DictionaryCacheRow | null> {
    const res = await this.pool.query<{
      word_key: string;
      source: DictionaryCacheRow['source'];
      entry_json: DictionaryEntry[];
      lexical_json: LexicalData | null;
      public_enrichment_json: PhraseologyEnrichment | null;
      expires_at: Date;
    }>(
      'SELECT * FROM dictionary_cache WHERE word_key = $1 AND public_entry AND expires_at > to_timestamp($2 / 1000.0)',
      [wordKey, now],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      wordKey: r.word_key,
      source: r.source,
      entryJson: r.entry_json,
      lexicalJson: r.lexical_json,
      enrichmentJson: r.public_enrichment_json,
      expiresAt: r.expires_at.getTime(),
    };
  }

  async putDictionaryCache(row: DictionaryCacheRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO dictionary_cache (word_key, source, entry_json, lexical_json, public_enrichment_json, expires_at, updated_at, public_entry)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, to_timestamp($6 / 1000.0), NOW(), TRUE)
       ON CONFLICT (word_key) DO UPDATE SET
         source = EXCLUDED.source,
         entry_json = EXCLUDED.entry_json,
         lexical_json = EXCLUDED.lexical_json,
         public_entry = TRUE,
         public_enrichment_json = EXCLUDED.public_enrichment_json,
         expires_at = EXCLUDED.expires_at,
         updated_at = NOW()`,
      [
        row.wordKey,
        row.source,
        JSON.stringify(row.entryJson),
        row.lexicalJson ? JSON.stringify(row.lexicalJson) : null,
        row.enrichmentJson ? JSON.stringify(row.enrichmentJson) : null,
        row.expiresAt,
      ],
    );
  }

  async patchDictionaryLexical(wordKey: string, lexical: LexicalData): Promise<void> {
    await this.pool.query(
      'UPDATE dictionary_cache SET lexical_json = $2::jsonb, updated_at = NOW() WHERE word_key = $1 AND public_entry AND expires_at > NOW()',
      [wordKey, JSON.stringify(lexical)],
    );
  }

  async patchDictionaryEnrichment(
    wordKey: string,
    enrichment: PhraseologyEnrichment,
  ): Promise<void> {
    await this.pool.query(
      'UPDATE dictionary_cache SET public_enrichment_json = $2::jsonb, updated_at = NOW() WHERE word_key = $1 AND public_entry AND expires_at > NOW()',
      [wordKey, JSON.stringify(enrichment)],
    );
  }

  async consumeAiQuota(userId: string, day: string, limit: number) {
    return this.withTenant(userId, async (client) => {
      const res = await client.query<{ ai_checks: number }>(
        `INSERT INTO usage_quotas (user_id, day, ai_checks, speech_seconds)
         VALUES ($1, $2::date, 1, 0)
         ON CONFLICT (user_id, day) DO UPDATE
           SET ai_checks = usage_quotas.ai_checks + 1
           WHERE usage_quotas.ai_checks < $3
         RETURNING ai_checks`,
        [userId, day, limit],
      );
      if (res.rowCount === 1) return { allowed: true, used: res.rows[0].ai_checks };
      return { allowed: false, used: limit };
    });
  }

  async consumeSpeechQuota(userId: string, day: string, seconds: number, limit: number) {
    if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > limit) {
      return { allowed: false, used: 0 };
    }
    return this.withTenant(userId, async (client) => {
      const res = await client.query<{ speech_seconds: number }>(
        `INSERT INTO usage_quotas (user_id, day, ai_checks, speech_seconds)
         VALUES ($1, $2::date, 0, $3)
         ON CONFLICT (user_id, day) DO UPDATE
           SET speech_seconds = usage_quotas.speech_seconds + $3
           WHERE usage_quotas.speech_seconds + $3 <= $4
         RETURNING speech_seconds`,
        [userId, day, seconds, limit],
      );
      if (res.rowCount === 1) return { allowed: true, used: res.rows[0].speech_seconds };
      return { allowed: false, used: limit };
    });
  }

  async consumeRateLimit(bucketKey: string, limit: number, windowMs: number, now = Date.now()) {
    const resetAt = now + windowMs;
    const res = await this.pool.query<{ count: number; reset_at: Date }>(
      `INSERT INTO rate_limits (bucket_key, count, reset_at)
       VALUES ($1, 1, to_timestamp($2 / 1000.0))
       ON CONFLICT (bucket_key) DO UPDATE SET
         count = CASE WHEN rate_limits.reset_at <= to_timestamp($3 / 1000.0) THEN 1 ELSE rate_limits.count + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= to_timestamp($3 / 1000.0) THEN to_timestamp($2 / 1000.0) ELSE rate_limits.reset_at END
       RETURNING count, reset_at`,
      [bucketKey, resetAt, now],
    );
    const row = res.rows[0];
    const allowed = row.count <= limit;
    return {
      allowed,
      remaining: Math.max(0, limit - row.count),
      resetAt: row.reset_at.getTime(),
    };
  }
}
