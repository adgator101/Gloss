import { UserError } from './errors.ts';
import * as z from 'zod/mini';
import { parseSyncPayload } from './schema.ts';
import {
  libraryRecord,
  recordLimits,
  type LibraryKind,
  type LibraryPatch,
  type LibraryRecord,
} from './libraryRecords.ts';
import {
  openLibraryIndex,
  openLibraryValue,
  sealLibraryValue,
  type SyncKey,
  type VaultCredential,
} from './vault.ts';
import type { SyncPayload } from './wordType.ts';

// Kept only with the unlocked snapshot. Compare canonical, validated JSON so
// edits, reordering, imports and tombstones need no fragile dirty flags.
export type LibraryBaseline = { kind: LibraryKind; iv: string; json: string }[];
const ids = (kind: LibraryKind) =>
  z.array(libraryRecord.shape.iv).check(z.maxLength(recordLimits[kind]));
const indexSchema = z.strictObject({
  version: z.int().check(z.positive()),
  profile: z.record(z.string(), z.unknown()),
  word: ids('word'),
  session: z.optional(ids('session')),
  day: z.optional(ids('day')),
  stats: z.optional(libraryRecord.shape.iv),
});

async function batches<T, R>(items: T[], run: (item: T) => Promise<R>) {
  const output: R[] = [];
  for (let i = 0; i < items.length; i += 64)
    output.push(...(await Promise.all(items.slice(i, i + 64).map(run))));
  return output;
}

export async function prepareLibraryWrite(
  payload: SyncPayload,
  key: SyncKey,
  version: number,
  previous: LibraryBaseline = [],
) {
  const data = parseSyncPayload(payload);
  if (!data) throw new UserError('Invalid library data. No changes uploaded.');
  const { savedWords, practice, stats, ...profile } = data;
  const { activity, ...totals } = stats ?? {};
  const patch: LibraryPatch = { insert: [], remove: [] };
  const baseline: LibraryBaseline = [];
  const unused = new Map<string, LibraryBaseline>();
  for (const row of previous) {
    const id = row.kind + row.json;
    const group = unused.get(id) ?? [];
    group.push(row);
    unused.set(id, group);
  }
  async function store(kind: LibraryKind, item: unknown) {
    const json = JSON.stringify(item);
    const existing = unused.get(kind + json)?.pop();
    if (existing) {
      baseline.push(existing);
      return existing.iv;
    }
    const value = await sealLibraryValue(key, kind, json);
    patch.insert.push({ kind, ...value });
    baseline.push({ kind, iv: value.iv, json });
    return value.iv;
  }
  const index = {
    version,
    profile,
    word: await batches(savedWords, (item) => store('word', item)),
    session: practice && (await batches(practice, (item) => store('session', item))),
    day: activity && (await batches(activity, (item) => store('day', item))),
    stats: stats && (await store('stats', totals)),
  };
  for (const group of unused.values()) {
    for (const { kind, iv } of group) patch.remove.push({ kind, iv });
  }
  const envelope = {
    ...key.header,
    format: 'gloss-library',
    payload: await sealLibraryValue(key, 'library-index', JSON.stringify(index)),
  };
  return { envelope, patch, baseline };
}

export async function openLibrary(
  content: string,
  records: LibraryRecord[],
  version: number,
  ownerId: string,
  access: SyncKey | VaultCredential,
  previous: LibraryBaseline = [],
) {
  const opened = await openLibraryIndex(content, ownerId, access);
  const index = indexSchema.parse(opened.index);
  const invalid = 'The library is incomplete or has changed. Reload before saving.';
  if (index.version !== version || (index.day && !index.stats)) throw new UserError(invalid);
  const known = new Map(previous.map((row) => [row.iv, row]));
  const remaining = new Map(records.map((row) => [row.iv, row]));
  if (remaining.size !== records.length) throw new UserError(invalid);
  const baseline: LibraryBaseline = [];
  async function load(kind: LibraryKind, iv: string) {
    const row = remaining.get(iv);
    const prior = known.get(iv);
    // Claim the ID before yielding so a duplicate can't pass in the same batch.
    remaining.delete(iv);
    known.delete(iv);
    let json: string;
    if (row && row.kind === kind) json = await openLibraryValue(opened.key, kind, row);
    else if (!row && prior?.kind === kind) json = prior.json;
    else throw new UserError(invalid);
    baseline.push({ kind, iv, json });
    return JSON.parse(json) as unknown;
  }
  const totals =
    index.stats && z.record(z.string(), z.unknown()).parse(await load('stats', index.stats));
  const activity = index.day && (await batches(index.day, (iv) => load('day', iv)));
  const data = parseSyncPayload({
    ...index.profile,
    savedWords: await batches(index.word, (iv) => load('word', iv)),
    ...(index.session
      ? { practice: await batches(index.session, (iv) => load('session', iv)) }
      : {}),
    ...(totals ? { stats: { ...totals, ...(activity ? { activity } : {}) } } : {}),
  });
  if (!data || remaining.size) throw new UserError(invalid);
  return { key: opened.key, data, baseline };
}
