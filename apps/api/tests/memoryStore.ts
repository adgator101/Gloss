import { randomUUID } from 'node:crypto';
import type { LibraryPatch, LibraryRecord } from '@gloss/core/libraryRecords';
import {
  applyMemoryPatch,
  checkLegacyUpdate,
  splitLibraryHeader,
  restoreEnvelope,
  LibraryConflict,
  type LibraryWrite,
} from '../src/libraryStore.ts';
import {
  AccountLimitError,
  canIssueSession,
  type SessionKind,
  type SessionGrant,
  BYTE_LIMIT,
  RECORD_LIMIT,
  RECORD_PAGE_SIZE,
  type ApiStore,
  type DictionaryCacheRow,
  type LexicalData,
  type LibraryRow,
  type PhraseologyEnrichment,
  type PutRecordResult,
  type RecordType,
  type SessionRow,
  type UserRow,
  type VaultHeaderRow,
  type VaultRecordRow,
} from '../src/store.ts';

const MAX_RATE_BUCKETS = 10_000;

export class MemoryApiStore implements ApiStore {
  private createdVersions = new WeakMap<LibraryRecord, number>();
  private split = new Set<string>();
  private libraries = new Map<string, LibraryRow>();
  private cursor = 0;
  async getLibraryHeader(userId: string) {
    const lib = this.libraries.get(userId);
    return lib
      ? {
          version: lib.version,
          header: this.split.has(userId) ? splitLibraryHeader(lib.envelope) : null,
        }
      : null;
  }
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
  async putLibrary(
    userId: string,
    expected: number,
    write: LibraryWrite,
    patch?: LibraryPatch,
    keepSession?: string,
  ) {
    const current = this.libraries.get(userId);
    if ((current?.version ?? 0) !== expected || (current?.records && !patch)) return null;
    if (keepSession && current && JSON.parse(current.envelope).schemaVersion === 2)
      throw new LibraryConflict();
    if (typeof write === 'string' && this.split.has(userId) && !keepSession)
      throw new LibraryConflict();
    if (current && typeof write === 'string') checkLegacyUpdate(current.envelope, write);
    const envelope =
      typeof write === 'string'
        ? write
        : restoreEnvelope(
            write.header ?? splitLibraryHeader(current!.envelope),
            JSON.stringify(write.index),
          );
    const next: LibraryRow = { envelope, version: expected + 1 };
    if (patch) {
      next.records = applyMemoryPatch(current, envelope, patch);
      for (const row of patch.insert) this.createdVersions.set(row, next.version);
    }
    if (typeof write !== 'string') this.split.add(userId);
    else this.split.delete(userId);
    this.libraries.set(userId, next);
    return expected + 1;
  }
  async issueSession(hash: Uint8Array, grant: SessionGrant, now: number) {
    const item = this.sessions.get(this.hashKey(hash));
    if (
      !item?.kind ||
      item.revokedAt !== null ||
      item.expiresAt <= now ||
      !canIssueSession(item.kind, grant.kind)
    )
      return false;
    if (item.kind === 'pair') item.revokedAt = now;
    await this.createSession(item.userId, grant.tokenHash, grant.expiresAt, grant.kind);
    return true;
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
    kind: SessionKind = 'web',
  ): Promise<SessionRow> {
    const row: SessionRow = {
      id: randomUUID(),
      kind,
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
