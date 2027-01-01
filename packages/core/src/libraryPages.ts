import * as z from 'zod/mini';
import { UserError } from './errors.ts';
import {
  libraryRecord,
  recordLimits,
  type LibraryKind,
  type LibraryPatch,
} from './libraryRecords.ts';
import { sealLibraryValue, type LibraryKey } from './vault.ts';
import { savedWordSchema } from './schema.ts';
import type { SavedWord } from './wordType.ts';

export const pageSize = 128;
export type Group = Exclude<LibraryKind, 'page'>;
export type Row = { kind: LibraryKind; iv: string; json: string };
export type Section = { rows: Row[]; pages: Row[] };
const iv = libraryRecord.shape.iv;
export const pageIds = z.array(iv).check(z.minLength(1), z.maxLength(pageSize));
export function references(kind: Group) {
  return z.union([
    z.array(iv).check(z.maxLength(recordLimits[kind])),
    z.strictObject({
      pages: z
        .array(iv)
        .check(z.minLength(1), z.maxLength(Math.ceil(recordLimits[kind] / pageSize))),
    }),
  ]);
}

export function pointer({ rows, pages }: Section) {
  return pages.length ? { pages: pages.map((p) => p.iv) } : rows.map((r) => r.iv);
}

// Only canonical, deeply frozen words can skip validation on the next save.
const validated = new WeakSet<SavedWord>();
export function freezeWords(words: SavedWord[]) {
  for (const word of words) {
    if (validated.has(word)) continue;
    if (word.tags) Object.freeze(word.tags);
    if (word.srs) Object.freeze(word.srs);
    validated.add(Object.freeze(word));
  }
  Object.freeze(words);
  return words;
}

export function checkedWords(words: SavedWord[]) {
  if (!Array.isArray(words) || words.length > recordLimits.word)
    throw new UserError('Invalid wordbook. No changes uploaded.');
  return freezeWords(
    Array.from(words, (word) => {
      if (validated.has(word)) return word;
      const result = savedWordSchema.safeParse(word);
      if (!result.success) throw new UserError('Invalid word. No changes uploaded.');
      return result.data;
    }),
  );
}

export async function batches<T, R>(items: T[], run: (item: T, index: number) => Promise<R>) {
  const output: R[] = [];
  for (let start = 0; start < items.length; start += 64)
    output.push(
      ...(await Promise.all(items.slice(start, start + 64).map((item, i) => run(item, start + i)))),
    );
  return output;
}

// Match identical rows once, including duplicates. The wordbook is newest
// first, so anchoring its pages at the end keeps prepends in one page.
export async function reconcile(
  kind: Group,
  items: unknown[],
  previous: Section | undefined,
  key: LibraryKey,
  patch: LibraryPatch,
  priorWords?: SavedWord[],
): Promise<Section> {
  async function replace(type: LibraryKind, old: Row[], jsons: string[]) {
    const unused = new Map<string, Row[]>();
    for (const row of old) {
      const group = unused.get(row.json) ?? [];
      group.push(row);
      unused.set(row.json, group);
    }
    const next = await batches(jsons, async (json) => {
      const prior = unused.get(json)?.pop();
      if (prior) return prior;
      const value = await sealLibraryValue(key, type, json);
      patch.insert.push({ kind: type, ...value });
      return { kind: type, iv: value.iv, json };
    });
    for (const group of unused.values())
      for (const row of group) patch.remove.push({ kind: type, iv: row.iv });
    return next;
  }
  async function matchItems() {
    if (!previous || !priorWords)
      return replace(
        kind,
        previous?.rows ?? [],
        items.map((item) => JSON.stringify(item)),
      );
    // Align from the end so a new bookmark doesn't reserialize the wordbook.
    const shift = items.length - priorWords.length;
    const rows = new Array<Row>(items.length);
    const unmatched: Row[] = [];
    const changed: number[] = [];
    for (let i = Math.min(0, shift); i < items.length; i++) {
      const prior = i - shift;
      if (i >= 0 && prior >= 0 && items[i] === priorWords[prior]) {
        rows[i] = previous.rows[prior];
      } else {
        if (prior >= 0) unmatched.push(previous.rows[prior]);
        if (i >= 0) changed.push(i);
      }
    }
    const replacements = await replace(
      kind,
      unmatched,
      changed.map((i) => JSON.stringify(items[i])),
    );
    changed.forEach((index, i) => {
      rows[index] = replacements[i];
    });
    return rows;
  }
  const rows = await matchItems();
  const chunks: string[] = [];
  if (rows.length > pageSize) {
    const first =
      kind === 'word' || kind === 'history' ? rows.length % pageSize || pageSize : pageSize;
    for (let i = 0; i < rows.length; ) {
      const end = i + (i === 0 ? first : pageSize);
      chunks.push(JSON.stringify(rows.slice(i, end).map((r) => r.iv)));
      i = end;
    }
  }
  return { rows, pages: await replace('page', previous?.pages ?? [], chunks) };
}
