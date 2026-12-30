import {
  DEFAULT_LEARNING_STATS,
  decryptPractice,
  encryptPractice,
  mergePractice,
  gradePractice,
  type PracticeRound,
  savedWordSchema,
  statsSchema,
  type SavedWord,
  type LearningStats,
  withLibraryLock,
  withLegacyGoal,
} from '@gloss/core';

export interface Library {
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
  return words
    .toSorted((a, b) => (a.srs?.dueAt ?? a.savedAt) - (b.srs?.dueAt ?? b.savedAt))
    .slice(0, remaining);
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
export async function recordPractice(round: PracticeRound, answer: string, target?: SavedWord) {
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
  const log = await decryptPractice(current.practiceVault);
  const prior = log.find((s) => s.id === round.session.id);
  if ((prior?.attempts.length ?? 0) !== round.session.attempts.length)
    throw new Error('This session changed in another tab. Start a new session.');
  const result = gradePractice(round, current.savedWords, current.stats, answer);
  const sessions = mergePractice(log, [result.round.session]);
  const practiceVault = await encryptPractice(sessions);
  const library = await accessLibrary({
    ...current,
    savedWords: result.savedWords,
    stats: result.stats,
    practiceVault,
  });
  return { library, round: result.round, correct: result.correct, sessions, practiceVault };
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
