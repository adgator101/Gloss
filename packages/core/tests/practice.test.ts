import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildContextCloze,
  checkAnswer,
  createInitialSRS,
  createSyncKey,
  decryptPractice,
  DEFAULT_LEARNING_STATS,
  encryptPractice,
  exportEncryptedVault,
  gradePractice,
  importEncryptedVault,
  mergePractice,
  MAX_PRACTICE_SESSIONS,
  mergeSyncPayloads,
  openSyncPayload,
  activePracticeStats,
  practiceStats,
  prepareSync,
  sealSyncPayload,
  startPractice,
  writeDrive,
  type PracticeSession,
  type SavedWord,
  type SyncPayload,
} from '../src/index.ts';

const now = 1_750_000_000_000;
const rng = () => 0.999;
const words: SavedWord[] = [
  ['lucid', 'Clear and easy to understand.', 'Her lucid explanation made the idea click.'],
  ['glean', 'Gather information gradually.', 'What can we glean from the notes in the margin?'],
  ['nuance', 'A subtle difference.', 'The translation missed a nuance of the original.'],
  ['deft', 'Showing skill.', 'A deft edit turned the paragraph into one line.'],
  ['linger', 'Stay longer than expected.', 'The images linger long after the story ends.'],
].map(([word, definition, example]) => ({
  word,
  definition,
  example,
  partOfSpeech: '',
  phonetic: null,
  savedAt: now - 10,
}));
const initial = DEFAULT_LEARNING_STATS;
const journal: PracticeSession[] = [
  {
    id: 'private-session',
    mode: 'typing',
    startedAt: now,
    attempts: [{ kind: 'typing', word: 'deft', correct: false, retry: false }],
  },
];

test('a mixed daily round covers every exercise, avoids identical questions and never serves a removed word', () => {
  const collection = [...words, { ...words[0], word: 'gone', deletedAt: now }];
  const { questions } = startPractice(collection, 'daily', [], now, rng);
  assert.equal(questions.length, 8);
  assert.deepEqual(
    new Set(questions.map((q) => q.kind)),
    new Set(['meaning', 'word', 'typing', 'context', 'builder', 'phrase', 'form']),
  );
  assert.deepEqual(new Set(questions.map((q) => q.word)), new Set(words.map((w) => w.word)));
  assert.equal(new Set(questions.map((q) => q.kind + q.word)).size, 8);
  for (const q of questions) {
    assert.ok(checkAnswer(q, q.answer));
    assert.equal(checkAnswer(q, ''), false);
    if (q.kind === 'builder') {
      assert.notEqual(q.choices.join(' '), q.answer);
      assert.deepEqual([...q.choices].sort(), q.answer.split(' ').sort());
    } else if (q.choices.length) {
      assert.equal(new Set(q.choices).size, q.choices.length);
      assert.ok(q.choices.includes(q.answer));
      assert.ok(q.choices.length > 1);
    }
  }
});

test('real context takes precedence, including multi-word and Unicode boundaries', () => {
  const contextSentence = 'A lucid note with a LUCID example.';
  const collection = [{ ...words[0], contextSentence }, ...words.slice(1)];
  const cloze = startPractice(collection, 'daily', [], now, rng).questions.find(
    (q) => q.kind === 'context',
  )!;
  assert.equal(cloze.source, 'reading');
  assert.equal(cloze.prompt, 'A _____ note with a _____ example.');
  assert.equal(buildContextCloze('café', 'cafés at a CAFÉ.'), 'cafés at a _____.');
  assert.equal(buildContextCloze('set up', 'We set up camp.'), 'We _____ camp.');
  assert.equal(buildContextCloze('set', 'upset'), null);
  assert.equal(buildContextCloze('a+b', 'An a+b test.'), 'An _____ test.');
});

test('sentence builder keeps repeated tokens and never uses unrelated text', () => {
  const word = { ...words[0], contextSentence: 'The lucid prose was very very clear.' };
  const round = startPractice([word], 'daily', [], now, rng);
  const builder = round.questions.find((q) => q.kind === 'builder')!;
  assert.equal(builder.answer, word.contextSentence);
  assert.equal(builder.choices.filter((t) => t === 'very').length, 2);
  assert.ok(!checkAnswer(builder, 'The lucid prose was very clear.'));
  const sparse = startPractice(
    [{ ...word, word: 'stranger', contextSentence: 'No usable source.' }],
    'daily',
    [],
    now,
    rng,
  );
  assert.ok(sparse.questions.every((q) => ['meaning', 'word', 'typing'].includes(q.kind)));
  assert.throws(() => startPractice([]));
});

test('typing requires the saved spelling and accepts case, spacing and typographic apostrophes', () => {
  const round = startPractice([{ ...words[0], word: "writer's block" }], 'typing', [], now, rng);
  const q = round.questions[0];
  assert.equal(q.kind, 'typing');
  assert.equal(q.choices.length, 0);
  assert.ok(checkAnswer(q, '  WRITER’S   BLOCK '));
  assert.ok(!checkAnswer(q, 'writers block'));
  assert.ok(!checkAnswer(q, 'writer'));
});

test('due words are preferred and weak terms get priority within the pool', () => {
  const due = Array.from({ length: 12 }, (_, i) => ({ ...words[0], word: 'term' + i }));
  const backlog = [...due, words[3], { ...words[4], srs: createInitialSRS(now + 9999) }];
  const { questions } = startPractice(backlog, 'typing', journal, now, rng);
  assert.equal(questions[0].word, 'deft');
  assert.equal(new Set(questions.map((q) => q.word)).size, 8);
  assert.ok(!questions.some((q) => q.word === 'linger'));
});

test('a new save excludes previous misses from recommendations and practice priority', () => {
  const again = { ...words[3], word: 'Deft', savedAt: now + 1 };
  const collection = [words[0], again];
  assert.equal(activePracticeStats(journal, collection).length, 0);
  assert.equal(activePracticeStats(journal, [{ ...words[3], deletedAt: now }]).length, 0);
  const round = startPractice(collection, 'typing', journal, now + 2, rng);
  assert.equal(round.questions[0].word, 'lucid');
  const current = { ...journal[0], id: 'recent', startedAt: again.savedAt };
  const rows = activePracticeStats([current, ...journal], collection);
  assert.equal(rows[0].item, again);
  assert.equal(rows[0].misses, 1);
  assert.equal(journal[0].attempts.length, 1);
});

test('every miss gets one retry, all answer patterns finish within 8–12 exercises', () => {
  const source = startPractice(words, 'daily', [], now, rng);
  for (let bits = 0; bits < 256; bits++) {
    let round = source;
    let library = words;
    let stats = initial;
    while (!round.session.completedAt) {
      const i = round.session.attempts.length;
      assert.ok(i < 12);
      const q = round.questions[i];
      const answer = (bits & (1 << i)) !== 0 ? q.answer : '';
      const result = gradePractice(round, library, stats, answer, now + i, rng);
      round = result.round;
      library = result.savedWords;
      stats = result.stats;
    }
    const { attempts } = round.session;
    assert.ok(attempts.length >= 8 && attempts.length <= 12);
    assert.equal(stats.totalReviews, attempts.length);
    assert.equal(stats.correctReviews, attempts.filter((a) => a.correct).length);
    const keys = (a: (typeof attempts)[number]) => a.kind + ':' + a.word;
    assert.deepEqual(
      attempts.filter((a) => !a.retry && !a.correct).map(keys),
      attempts.filter((a) => a.retry).map(keys),
    );
    assert.throws(() => gradePractice(round, library, stats, ''));
  }
  assert.equal(source.session.attempts.length, 0);
  assert.equal(initial.totalReviews, 0);
});

test('a corrected miss still has a short SM-2 interval and repeated success cannot stack weeks of credit', () => {
  const reviewed = { ...words[0], srs: { ...createInitialSRS(now), interval: 24, repetitions: 5 } };
  const start = startPractice([reviewed], 'typing', [], now, rng);
  const missed = gradePractice(start, [reviewed], initial, 'wrong', now, rng);
  const retry = gradePractice(missed.round, missed.savedWords, missed.stats, 'lucid', now + 1, rng);
  assert.equal(retry.savedWords[0].srs?.dueAt, now + 600_000);
  assert.equal(retry.savedWords[0].srs?.lapses, 1);
  assert.equal(retry.stats.totalReviews, 2);
  assert.equal(retry.stats.correctReviews, 1);
  assert.deepEqual(practiceStats([retry.round.session]), [
    { word: 'lucid', misses: 1, recovered: 1, attempts: 1 },
  ]);
  let round = startPractice([words[0]], 'daily', [], now, rng);
  let library = [words[0]];
  for (let i = 0; i < 8; i++) {
    const result = gradePractice(round, library, initial, round.questions[i].answer, now + i, rng);
    round = result.round;
    library = result.savedWords;
  }
  assert.equal(library[0].srs?.interval, 1);
  assert.equal(library[0].srs?.repetitions, 1);
});

test('history merges partial and completed records by ID and keeps the most recent sessions', () => {
  const completed = {
    ...journal[0],
    completedAt: now + 1,
    attempts: [...journal[0].attempts, { ...journal[0].attempts[0], retry: true, correct: true }],
  };
  assert.deepEqual(mergePractice(journal, [completed], journal), [completed]);
  assert.deepEqual(mergePractice([completed], journal), [completed]);
  const many = Array.from({ length: MAX_PRACTICE_SESSIONS + 20 }, (_, i) => ({
    ...completed,
    id: String(i),
    startedAt: i,
  }));
  assert.equal(mergePractice(many).length, MAX_PRACTICE_SESSIONS);
  assert.equal(mergePractice(many).at(-1)?.startedAt, 20);
});

test('local practice uses fresh authenticated encryption and rejects swapped keys, tampering and raw answers', async () => {
  const make = async () => ({
    deviceId: 'unit-test',
    dek: await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]),
  });
  const key = await make();
  const stored = await encryptPractice(journal, key);
  assert.doesNotMatch(stored, /private-session|deft|typing|attempts/);
  assert.deepEqual(await decryptPractice(stored, key), journal);
  assert.notEqual(JSON.parse(stored).iv, JSON.parse(await encryptPractice(journal, key)).iv);
  await assert.rejects(decryptPractice(stored, await make()));
  const damaged = JSON.parse(stored);
  damaged.ciphertext = damaged.ciphertext.slice(4);
  await assert.rejects(decryptPractice(JSON.stringify(damaged), key));
  const invalid = {
    ...journal[0],
    attempts: [{ ...journal[0].attempts[0], text: 'secret input' }],
  };
  await assert.rejects(encryptPractice([invalid], key));
});

test('encrypted backups and Drive retain practice records and unencrypted sync is refused', async () => {
  const pass = 'practice test passphrase';
  const backup = await exportEncryptedVault({ savedWords: words, practice: journal }, pass);
  assert.doesNotMatch(backup.content, /private-session|typing|attempts/);
  assert.deepEqual(
    (await importEncryptedVault(backup.content, { passphrase: pass })).practice,
    journal,
  );
  const owner = 'user-1';
  const { key } = await createSyncKey(owner, pass);
  const local: SyncPayload = {
    meta: { deviceId: 'device', lastModifiedAt: now, strategy: 'lww', schemaVersion: 1 },
    savedWords: words,
    practice: journal,
  };
  const remote = { ...local, practice: [{ ...journal[0], id: 'elsewhere' }] };
  const fresh = { format: 'new', version: 'new' } as const;
  await assert.rejects(prepareSync(local, fresh, owner, undefined), /Unlock/);
  await assert.rejects(
    writeDrive('unused', owner, 'new', JSON.stringify(local), 'legacy'),
    /Invalid local/,
  );
  const content = await sealSyncPayload(remote, key);
  const update = await prepareSync(
    local,
    { format: 'encrypted', version: 'file:2', content },
    owner,
    { ownerId: owner, key },
  );
  assert.doesNotMatch(update.content!, /private-session|typing|elsewhere/);
  const { data } = await openSyncPayload(update.content!, owner, key);
  assert.equal(data.practice?.length, 2);
  assert.deepEqual(mergeSyncPayloads(local, remote).payload.practice, data.practice);
  assert.deepEqual(local.practice, journal);
});

test('focused sentence rounds find usable sentences beyond the first eight and retry a miss', () => {
  const noContext = Array.from({ length: 10 }, (_, i) => ({
    ...words[0],
    word: 'word' + i,
    example: undefined,
    savedAt: now - 200,
  }));
  assert.throws(() => startPractice(noContext, 'builder'), /sentence/);
  const items = [...noContext, words[0], { ...words[2], deletedAt: now }];
  const round = startPractice(items, 'builder', [], now, rng);
  assert.equal(round.questions.length, 1);
  const question = round.questions[0];
  assert.equal(question.kind, 'builder');
  assert.equal(question.answer, words[0].example);
  const missed = gradePractice(round, items, initial, '', now);
  assert.equal(missed.round.questions[1].retry, true);
  const retry = gradePractice(
    missed.round,
    missed.savedWords,
    missed.stats,
    question.answer,
    now + 1,
  );
  assert.equal(retry.round.session.completedAt, now + 1);
  assert.equal(retry.stats.correctReviews, 1);
});
