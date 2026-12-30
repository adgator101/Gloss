import * as z from 'zod/mini';

// Each row is immutable. Its random IV also identifies it in the encrypted
// index, so the server never needs a word, session ID or calendar date.
export const recordLimits = {
  word: 10_000,
  session: 250,
  day: 371,
  stats: 1,
  history: 500,
  page: 128,
};
export const recordKinds = ['word', 'session', 'day', 'stats', 'history', 'page'] as const;
export type LibraryKind = (typeof recordKinds)[number];
const id = {
  kind: z.enum(recordKinds),
  iv: z.string().check(z.regex(/^[a-zA-Z0-9+/]{16}$/)),
};
export const libraryRecord = z.strictObject({
  ...id,
  ciphertext: z.string().check(z.minLength(24), z.regex(/^[a-zA-Z0-9+/]+={0,2}$/)),
});
export const maxRecords = Object.values(recordLimits).reduce((a, b) => a + b);
// Check lengths before the schema visits every element and allocates issues.
// A full replacement may legitimately insert and remove maxRecords rows each.
export function oversizedLibraryPatch(body: unknown): boolean {
  if (!body || typeof body !== 'object' || !('patch' in body)) return false;
  const { patch } = body;
  if (!patch || typeof patch !== 'object') return false;
  return (
    ('insert' in patch && Array.isArray(patch.insert) && patch.insert.length > maxRecords) ||
    ('remove' in patch && Array.isArray(patch.remove) && patch.remove.length > maxRecords)
  );
}

export const libraryPatch = z
  .strictObject({
    insert: z.array(libraryRecord).check(z.maxLength(maxRecords)),
    remove: z.array(z.strictObject(id)).check(z.maxLength(maxRecords)),
  })
  .check(
    z.refine(({ insert, remove }) => {
      // Each IV occurs once across the patch, even when replacing an old row.
      const ids = new Set([...insert, ...remove].map((row) => row.iv));
      return ids.size === insert.length + remove.length;
    }),
  );
export type LibraryRecord = z.infer<typeof libraryRecord>;
export type LibraryPatch = z.infer<typeof libraryPatch>;
