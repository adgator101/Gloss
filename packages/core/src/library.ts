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
  batches,
  checkedWords,
  freezeWords,
  pageIds,
  pageSize,
  pointer,
  reconcile,
  references,
  type Group,
  type Row,
  type Section,
} from './libraryPages.ts';
import {
  openLibraryIndex,
  openLibraryValue,
  type LibraryKey,
  type VaultCredential,
  sealLibraryValue,
} from './vault.ts';
import type { SavedWord, SyncPayload } from './wordType.ts';

export type LibraryBaseline = {
  owner: string;
  version: number;
  words: SavedWord[];
  sections: Record<Group, Section>;
};
export function libraryRecordIds(baseline: LibraryBaseline) {
  return allRows(baseline).map(({ kind, iv }) => ({ kind, iv }));
}
function allRows(baseline: LibraryBaseline) {
  return Object.values(baseline.sections).flatMap((s) => [...s.rows, ...s.pages]);
}
const indexSchema = z.strictObject({
  version: z.int().check(z.positive()),
  profile: z.record(z.string(), z.unknown()),
  word: references('word'),
  session: z.optional(references('session')),
  day: z.optional(references('day')),
  history: z.optional(references('history')),
  stats: z.optional(libraryRecord.shape.iv),
});

export async function prepareLibraryWrite(
  payload: SyncPayload,
  key: LibraryKey,
  version: number,
  previous?: LibraryBaseline,
) {
  const owner = key.header.ownerId;
  if (previous && (previous.owner !== owner || previous.version !== version - 1))
    throw new UserError('Reload the latest wordbook.');
  const data = parseSyncPayload({ ...payload, savedWords: [] });
  if (!data) throw new UserError('Invalid library data. No changes uploaded.');
  const reuse = previous && payload.savedWords === previous.words;
  data.savedWords = reuse ? previous.words : checkedWords(payload.savedWords);
  const { savedWords, practice, stats, history, ...profile } = data;
  const { activity, ...totals } = stats ?? {};
  const patch: LibraryPatch = { insert: [], remove: [] };
  function update(kind: Group, items: unknown[] = []) {
    return reconcile(
      kind,
      items,
      previous?.sections[kind],
      key,
      patch,
      kind === 'word' ? previous?.words : undefined,
    );
  }
  const prior = previous?.sections.word;
  const [word, session, day, statsRows, lookup] = await Promise.all([
    reuse && prior && (prior.pages.length || savedWords.length <= pageSize)
      ? prior
      : update('word', savedWords),
    update('session', practice),
    update('day', activity),
    update('stats', stats ? [totals] : []),
    update('history', history),
  ]);
  const index = {
    version,
    profile,
    word: pointer(word),
    session: practice && pointer(session),
    day: activity && pointer(day),
    history: history && pointer(lookup),
    stats: statsRows.rows[0]?.iv,
  };
  const envelope = {
    ...key.header,
    format: 'gloss-library' as const,
    payload: await sealLibraryValue(key, 'library-index', JSON.stringify(index)),
  };
  const baseline: LibraryBaseline = {
    owner,
    version,
    words: savedWords,
    sections: { word, session, day, stats: statsRows, history: lookup },
  };
  const request =
    version === 1
      ? { expectedVersion: 0, envelope, patch }
      : { expectedVersion: version - 1, ownerId: owner, index: envelope.payload, patch };
  return { envelope, patch, baseline, data, request };
}

export async function openLibrary(
  content: string,
  records: LibraryRecord[],
  version: number,
  ownerId: string,
  access: LibraryKey | VaultCredential,
  previous?: LibraryBaseline,
) {
  const opened = await openLibraryIndex(content, ownerId, access);
  const index = indexSchema.parse(opened.index);
  const invalid = 'The library is incomplete or has changed. Reload before saving.';
  if (
    index.version !== version ||
    (index.day && !index.stats) ||
    (previous && (previous.owner !== ownerId || previous.version > version))
  )
    throw new UserError(invalid);
  const known = new Map(previous && allRows(previous).map((row) => [row.iv, row]));
  const remaining = new Map(records.map((row) => [row.iv, row]));
  if (remaining.size !== records.length) throw new UserError(invalid);
  async function load(kind: LibraryKind, iv: string): Promise<Row> {
    const row = remaining.get(iv);
    const prior = known.get(iv);
    // Claim the ID before yielding so a duplicate can't pass in the same batch.
    remaining.delete(iv);
    known.delete(iv);
    if (row && row.kind === kind)
      return { kind, iv, json: await openLibraryValue(opened.key, kind, row) };
    if (!row && prior?.kind === kind) return prior;
    throw new UserError(invalid);
  }
  async function section(kind: Group, ref: string[] | { pages: string[] } = []): Promise<Section> {
    const pages = Array.isArray(ref) ? [] : await batches(ref.pages, (iv) => load('page', iv));
    const ids = Array.isArray(ref)
      ? ref
      : pages.flatMap((page) => pageIds.parse(JSON.parse(page.json)));
    if (ids.length > recordLimits[kind]) throw new UserError(invalid);
    return { pages, rows: await batches(ids, (iv) => load(kind, iv)) };
  }
  const word = await section('word', index.word);
  const session = await section('session', index.session);
  const day = await section('day', index.day);
  const history = await section('history', index.history);
  const stats = await section('stats', index.stats ? [index.stats] : []);
  const values = (s: Section) => s.rows.map((r) => JSON.parse(r.json) as unknown);
  const totals = index.stats && z.record(z.string(), z.unknown()).parse(values(stats)[0]);
  // Check ordered membership first. Only rows reused by identity have already
  // passed both authentication and validation in this unlocked session.
  const reuseWords =
    previous &&
    word.rows.length === previous.words.length &&
    word.rows.every((row, i) => row === previous.sections.word.rows[i]);
  const data = parseSyncPayload({
    ...index.profile,
    savedWords: reuseWords ? [] : values(word),
    ...(index.session ? { practice: values(session) } : {}),
    ...(index.history ? { history: values(history) } : {}),
    ...(totals ? { stats: { ...totals, ...(index.day ? { activity: values(day) } : {}) } } : {}),
  });
  if (!data || remaining.size) throw new UserError(invalid);
  data.savedWords = reuseWords ? previous.words : freezeWords(data.savedWords);
  const baseline: LibraryBaseline = {
    owner: ownerId,
    version,
    words: data.savedWords,
    sections: { word, session, day, history, stats },
  };
  return { key: opened.key, data, baseline };
}
