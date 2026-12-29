import {
  accounts,
  readAccount,
  saveAccount,
  type Snapshot,
} from '../../../packages/account/src/account.ts';
import { decryptPractice, encryptPractice } from '../../../packages/account/src/journal.ts';
import {
  DEFAULT_LEARNING_STATS,
  firstWords,
  mergePractice,
  mergeHistory,
  type ExtensionSettings,
  type LookupHistoryEntry,
  gradeMatch,
  gradePractice,
  rateCard,
  type PracticeSession,
  type SRSRating,
  type PracticeRound,
  savedWordSchema,
  statsSchema,
  type SavedWord,
  type LearningStats,
  withLibraryLock,
  withLegacyGoal,
} from '@gloss/core';

export interface Library {
  account?: Snapshot;
  legacy?: { settings?: ExtensionSettings; history: LookupHistoryEntry[] };
  savedWords: SavedWord[];
  stats: LearningStats;
  revision: number;
  extensionSnapshot?: string;
  practiceVault?: string;
}

// Offer a short typing round only when it can cover the remaining goal with
// distinct words. Use the same selection on the dashboard and the results page.
export function goalReviewWords(words: SavedWord[], remaining: number) {
  if (remaining < 1 || remaining > 5 || remaining > words.length) return [];
  return firstWords(
    words,
    remaining,
    (a, b) => (a.srs?.dueAt ?? a.savedAt) - (b.srs?.dueAt ?? b.savedAt),
  );
}

export const embedded =
  ['chrome-extension:', 'moz-extension:'].includes(globalThis.location?.protocol) &&
  Boolean(globalThis.chrome?.runtime?.id);

async function extensionLibrary(next?: Library): Promise<Library> {
  const storage = chrome.storage.local;
  const read = async () => {
    const stored = await storage.get([
      'savedWords',
      'glossLearningStats',
      'glossPracticeVault',
      'settings',
      'glossHistoryEntries',
      'searchHistory',
    ]);
    const savedWords = (stored.savedWords ?? []) as SavedWord[];
    const stats = withLegacyGoal(
      {
        ...DEFAULT_LEARNING_STATS,
        ...(stored.glossLearningStats as Partial<LearningStats>),
      },
      (stored.settings as { dailyReviewGoal?: number })?.dailyReviewGoal,
    );
    const practiceVault = stored.glossPracticeVault as string | undefined;
    const extensionSnapshot = JSON.stringify([savedWords, stats, practiceVault]);
    return validate({
      savedWords: [...savedWords].sort((a, b) => b.savedAt - a.savedAt),
      stats,
      revision: 0,
      extensionSnapshot,
      ...(accounts
        ? {
            legacy: {
              settings: stored.settings as ExtensionSettings | undefined,
              history: mergeHistory(
                [],
                (stored.glossHistoryEntries ?? stored.searchHistory ?? []) as LookupHistoryEntry[],
                50,
              ),
            },
          }
        : {}),
      practiceVault,
    });
  };
  if (!next) return read();
  return withLibraryLock(async () => {
    const latest = await read();
    if (latest.extensionSnapshot !== next.extensionSnapshot) {
      throw new Error(
        'The extension wordbook changed. Close this window and reopen the word to edit the latest version.',
      );
    }
    validate(next);
    if (next.savedWords.filter((item) => !item.deletedAt).length > 500)
      throw new Error('This change would exceed the extension’s 500-word limit.');
    await storage.set({
      savedWords: next.savedWords,
      glossLearningStats: next.stats,
      ...(next.practiceVault ? { glossPracticeVault: next.practiceVault } : {}),
    });
    return read();
  });
}

const storeName = 'library';
const recordKey = 'local';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('gloss-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(new Error('Browser storage is unavailable. Allow site data and reload.'));
  });
}

function validate(library: Library) {
  if (
    (library.practiceVault !== undefined && typeof library.practiceVault !== 'string') ||
    !Number.isSafeInteger(library.revision) ||
    !statsSchema.safeParse(library.stats).success ||
    !Array.isArray(library.savedWords) ||
    library.savedWords.some((word) => !savedWordSchema.safeParse(word).success)
  ) {
    throw new Error('Could not read the wordbook. Existing data is unchanged.');
  }
  return library;
}

// Read and compare the revision in the same transaction as the write. Never replace
// an unreadable wordbook or silently overwrite edits made in another tab.
export async function accessLibrary(next?: Library): Promise<Library> {
  if (!accounts) return legacyLibrary(next);
  if (next) {
    validate(next);
    if (!next.account || next.account.version !== next.revision)
      throw new Error('Reload the latest wordbook.');
    const data = {
      ...next.account.data,
      savedWords: next.savedWords,
      stats: next.stats,
      practice: await decryptPractice(next.practiceVault),
      meta: { ...next.account.data.meta, lastModifiedAt: Date.now() },
    };
    const account = await saveAccount({ ...next.account, data });
    return { ...next, account, revision: account.version };
  }
  return accountLibrary(await readAccount());
}

export async function accountLibrary(account: Snapshot): Promise<Library> {
  const { savedWords, stats, practice } = account.data;
  return validate({
    account,
    revision: account.version,
    savedWords,
    stats: stats ?? DEFAULT_LEARNING_STATS,
    practiceVault: practice?.length ? await encryptPractice(practice) : undefined,
  });
}

export async function legacyLibrary(next?: Library): Promise<Library> {
  if (accounts && next) throw new Error('Local saves are disabled for account libraries.');
  if (embedded) return extensionLibrary(next);
  const db = await openDatabase();
  try {
    return await new Promise<Library>((resolve, reject) => {
      const tx = db.transaction(storeName, next ? 'readwrite' : 'readonly');
      const store = tx.objectStore(storeName);
      const read = store.get(recordKey);
      let result: Library;
      read.onsuccess = () => {
        try {
          result =
            read.result === undefined
              ? { savedWords: [], stats: DEFAULT_LEARNING_STATS, revision: 0 }
              : validate(read.result);
          if (!next) return;
          if (next.revision !== result.revision)
            throw new Error(
              'Your wordbook changed in another tab. Reload to see it before saving.',
            );
          result = validate({ ...next, revision: result.revision + 1 });
          store.put(result, recordKey);
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(new Error('Storage failed. No changes were saved.'));
    });
  } finally {
    db.close();
  }
}

// Re-read for each attempt. Captures in another tab must survive a long session.
// The revision check in accessLibrary protects the write during encryption.
async function readLatest(target?: SavedWord) {
  const current = await accessLibrary();
  if (target) {
    const latest = current.savedWords.find((w) => w.word === target.word && !w.deletedAt);
    if (
      !latest ||
      latest.savedAt !== target.savedAt ||
      latest.definition !== target.definition ||
      latest.contextSentence !== target.contextSentence ||
      latest.example !== target.example
    ) {
      throw new Error('This word changed. Reload to practice the latest version.');
    }
  }
  return { current, log: await decryptPractice(current.practiceVault) };
}

async function write(
  { current, log }: Awaited<ReturnType<typeof readLatest>>,
  session: PracticeSession,
  { savedWords, stats }: Pick<Library, 'savedWords' | 'stats'>,
) {
  const sessions = mergePractice(log, [session]);
  const practiceVault = await encryptPractice(sessions);
  const library = await accessLibrary({ ...current, savedWords, stats, practiceVault });
  return { library, sessions, practiceVault };
}

function checkSession(log: PracticeSession[], session: PracticeSession) {
  const prior = log.find((s) => s.id === session.id);
  if ((prior?.attempts.length ?? 0) !== session.attempts.length)
    throw new Error('This session changed in another tab. Start a new session.');
}

export async function recordPractice(
  round: PracticeRound,
  answer: string,
  target?: SavedWord,
  evidence: { ms?: number; hint?: boolean } = {},
) {
  const latest = await readLatest(target);
  const { current, log } = latest;
  checkSession(log, round.session);
  const result = gradePractice(
    round,
    current.savedWords,
    current.stats,
    answer,
    Date.now(),
    Math.random,
    { ...evidence, log: log.filter((s) => s.id !== round.session.id) },
  );
  const saved = await write(latest, result.round.session, result);
  return { ...saved, round: result.round, correct: result.correct, xp: result.xp };
}

export async function recordCard(
  session: PracticeSession | undefined,
  target: SavedWord,
  rating: SRSRating,
  ms: number,
) {
  const latest = await readLatest(target);
  const { current, log } = latest;
  if (session) checkSession(log, session);
  const result = rateCard(session, target, current.savedWords, current.stats, rating, Date.now(), {
    ms,
    log: log.filter((s) => s.id !== session?.id),
  });
  const saved = await write(latest, result.session, result);
  return { ...saved, session: result.session, xp: result.xp };
}

export async function recordMatch(
  round: PracticeRound,
  pairs: { word: string; missed: boolean; ms: number }[],
  ms: number,
) {
  const latest = await readLatest();
  const { current, log } = latest;
  const result = gradeMatch(round, pairs, current.savedWords, current.stats, ms, Date.now(), log);
  const saved = await write(latest, result.round.session, result);
  return { ...saved, session: result.round.session, xp: result.xp };
}

export const samples = [
  [
    'lucid',
    'adjective',
    'Clear and easy to understand.',
    'Her lucid explanation made the idea click.',
  ],
  [
    'glean',
    'verb',
    'To gather information a little at a time.',
    'What can we glean from the notes in the margin?',
  ],
  [
    'nuance',
    'noun',
    'A subtle difference in meaning, feeling, or tone.',
    'The translation missed a nuance of the original.',
  ],
  [
    'deft',
    'adjective',
    'Showing skill and a light touch.',
    'A deft edit turned the paragraph into one line.',
  ],
  [
    'linger',
    'verb',
    'To stay longer than expected.',
    'The images linger long after the story ends.',
  ],
].map(
  ([word, partOfSpeech, definition, example]): SavedWord => ({
    word,
    partOfSpeech,
    definition,
    example,
    phonetic: null,
    savedAt: 0,
    tags: ['Starter'],
  }),
);

export function starterCollection(now = Date.now()) {
  return samples.map((item) => ({ ...item, savedAt: now, updatedAt: now }));
}
