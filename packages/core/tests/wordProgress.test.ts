import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LEARNING_STATS,
  createInitialSRS,
  focusWord,
  focusSet,
  gradePractice,
  planRevisit,
  practiceSchema,
  revisitTargets,
  startPractice,
  startRevisit,
  startWordPractice,
  wordActivity,
  wordProgress,
  type DrillKind,
  type PracticeSession,
  type SavedWord,
} from '../src/index.ts';

const before = new Date(2026, 2, 8, 23, 58).getTime();
const after = new Date(2026, 2, 9, 0, 2).getTime();
const day = 86_400_000;
const word: SavedWord = {
  word: 'lucid',
  definition: 'A lucid account is clear.',
  savedAt: before - 1000,
  phonetic: null,
  partOfSpeech: 'adjective',
  contextSentence: 'A LUCID line, a lucid explanation.',
};
const other = { ...word, word: 'quiet', definition: 'Making little sound.', savedAt: before - 500 };

test('meaning choices prefer saved words of the same part of speech, including in small libraries', () => {
  const keen = {
    ...other,
    word: 'keen',
    partOfSpeech: ' Adjective ',
    definition: 'Very interested.',
  };
  const choice = { ...word, word: 'choice', partOfSpeech: 'noun', definition: 'A decision.' };
  const saved = [
    word,
    other,
    choice,
    keen,
    { ...other, word: 'still' },
    { ...word, word: 'gone', deletedAt: before, definition: 'Deleted.' },
  ];
  const expected = new Set([word.definition, other.definition, keen.definition]);
  for (const value of [0, 0.25, 0.55, 0.99]) {
    const [first] = startWordPractice(word, saved, {}, before, () => value).questions;
    assert.equal(first.choices.length, 3);
    assert.deepEqual(new Set(first.choices), expected);
    const [single] = startWordPractice(word, [word, choice], {}, before, () => value).questions;
    assert.equal(new Set(single.choices).size, 3);
    assert.ok(!single.choices.includes(choice.definition));
    const match = startPractice([word], 'daily', [], before, () => value).questions.find(
      (q) => q.kind === 'word',
    )!;
    assert.doesNotMatch(match.prompt, /lucid/i);
    assert.equal(match.choices.length, 4);
    assert.ok(
      match.choices.every((w) => ['lucid', 'eager', 'brittle', 'generous', 'curious'].includes(w)),
    );
  }
});

function session(startedAt: number, ...events: [DrillKind, boolean, boolean?][]): PracticeSession {
  return {
    id: String(startedAt),
    mode: 'daily',
    startedAt,
    attempts: events.map(([kind, correct, retry = false]) => ({
      word: ' LUCID ',
      kind,
      correct,
      retry,
    })),
  };
}

test('skill evidence is per word and exercise, including incomplete sessions and retries', () => {
  const first = session(
    before,
    ['word', true],
    ['typing', false],
    ['builder', true],
    ['typing', true, true],
  );
  const second = session(before + 5, ['form', false], ['context', true]);
  const result = wordProgress([word, other], [first], before);
  assert.deepEqual(result.get('lucid'), { meaning: 'first', recall: 'retry', usage: 'first' });
  assert.equal(result.has('quiet'), false);
  assert.deepEqual(wordProgress([word], [second, first], before + 5).get('lucid'), {
    meaning: 'first',
    recall: 'first',
    usage: 'miss',
  });
  assert.equal(wordProgress([{ ...word, deletedAt: after }], [first], after).size, 0);
  assert.equal(wordProgress([{ ...word, savedAt: after }], [first], after).size, 0);
});

test('later recall requires a previous success and a first encounter typed on another local day', () => {
  const learn = session(before, ['meaning', true], ['context', true]);
  const typing = session(after, ['typing', true]);
  const exposed = session(after - 1, ['phrase', true]);
  const later = (...history: PracticeSession[]) =>
    wordProgress([word], history, after).get('lucid')?.later;
  const previous = wordProgress([word], [learn], after).get('lucid')!;
  assert.equal(previous.readyForLater, true);
  assert.equal(
    wordProgress([word], [learn, exposed], after).get('lucid')!.readyForLater,
    undefined,
  );
  assert.equal(startWordPractice(word, [word], previous, after).questions[0].kind, 'typing');
  const alternate = { ...word, example: 'The talk was lucid.' };
  assert.equal(
    startWordPractice(alternate, [alternate], previous, after).questions[0].prompt,
    'The talk was _____.',
  );
  assert.equal(later(typing, learn), 'first');
  assert.equal(later(typing, exposed, learn), undefined);
  assert.equal(later(typing, session(before, ['meaning', false])), undefined);
  assert.equal(later(session(after, ['context', false], ['context', true, true]), learn), 'miss');
  assert.equal(later(session(after, ['typing', true, true]), learn), undefined);
  assert.equal(later(session(before + 500, ['typing', true]), learn), undefined);
  assert.equal(later(session(after + day, ['typing', false]), typing, learn), 'miss');
});

test('word history combines sessions by local day without carrying over skills or counting later recall twice', () => {
  const learn = session(before, ['meaning', true], ['typing', false], ['typing', true, true]);
  const later = session(after, ['context', false], ['context', true, true]);
  const again = session(after + 500, ['phrase', true], ['typing', true]);
  const log = [again, later, learn];
  const { skills, history } = wordActivity([word, other], log, after + day);
  assert.deepEqual([...history.keys()], ['lucid']);
  assert.deepEqual(history.get('lucid'), [
    {
      day: '2026-03-08',
      lastSessionAt: before,
      attempts: 3,
      correct: 2,
      xp: 20,
      skills: { meaning: 'first', recall: 'retry' },
    },
    {
      day: '2026-03-09',
      lastSessionAt: after + 500,
      attempts: 4,
      correct: 3,
      xp: 30,
      skills: { recall: 'first', later: 'miss', usage: 'first' },
    },
  ]);
  assert.deepEqual(skills.get('lucid'), {
    meaning: 'first',
    recall: 'first',
    later: 'miss',
    usage: 'first',
    readyForLater: true,
  });
  const fresh = wordActivity([{ ...word, savedAt: after }], log, after);
  assert.equal(fresh.history.get('lucid')?.length, 1);
  assert.equal(fresh.skills.get('lucid')?.later, undefined);
  assert.equal(wordActivity([{ ...word, deletedAt: after }], log, after).history.size, 0);
  assert.equal(log[0], again);
});

test('revisit suggestions clear per skill, with separate evidence for later recall', () => {
  const learn = session(before, ['meaning', true], ['typing', false], ['typing', true, true]);
  const missed = session(after, ['context', false], ['context', true, true]);
  const sameDay = session(after + 1, ['typing', true]);
  const next = session(after + day, ['typing', true]);
  const suggestions = (...log: PracticeSession[]) =>
    wordActivity([word], log, after).revisit.map((row) => row.item.word);
  assert.deepEqual(suggestions(learn), ['lucid']);
  assert.deepEqual(suggestions(missed, learn, sameDay), ['lucid']);
  assert.deepEqual(suggestions(missed, learn, sameDay, next), []);
  assert.deepEqual(suggestions(learn, session(before + 1, ['typing', true])), []);
  const otherSkills = Array.from({ length: 10 }, (_, i) => session(after + i, ['phrase', true]));
  assert.deepEqual(suggestions(learn, ...otherSkills.slice(1)), ['lucid']);
  assert.deepEqual(suggestions(learn, ...otherSkills), []);
});

test('a short follow-up repeats just unresolved skills with recall before any reveal', () => {
  const miss = session(
    before,
    ['word', false],
    ['form', false],
    ['typing', false],
    ['typing', true, true],
  );
  const log = [session(before + 1, ['context', false], ['phrase', true]), miss];
  const rows = planRevisit(wordActivity([word, other], log, before + 2).revisit);
  const round = startRevisit(rows, [word, other], before + 2);
  assert.deepEqual(
    round.questions.map((q) => q.kind),
    ['context', 'word'],
  );
  assert.doesNotMatch(round.questions[0].prompt + round.questions[0].hint, /lucid/i);
  assert.ok(round.questions[1].choices.includes(other.word));
  assert.throws(() => startRevisit(rows, [{ ...word, savedAt: after }]), /word changed/);
  assert.throws(() => startRevisit(rows, [{ ...word, deletedAt: after }]), /word changed/);
  for (const kind of [
    'builder',
    'phrase',
    'form',
    'meaning',
    'word',
    'typing',
    'context',
  ] as const) {
    const single = planRevisit(
      wordActivity([word], [session(before, [kind, false])], after).revisit,
    );
    assert.deepEqual(
      startRevisit(single, [word]).questions.map((q) => q.kind),
      [kind],
    );
  }
});

test('follow-ups wait for an independent day before testing later recall again', () => {
  const log = [
    session(before, ['meaning', true]),
    session(after, ['context', false], ['context', true, true]),
  ];
  const plan = (time: number) => planRevisit(wordActivity([word], log, time).revisit);
  assert.deepEqual(plan(after)[0].drills, ['context']);
  log.push(session(after + 1, ['typing', true]));
  assert.equal(plan(after + 2)[0].waiting, true);
  assert.equal(revisitTargets(plan(after + 2)).length, 0);
  assert.throws(() => startRevisit(plan(after + 2), [word]), /ready to practice/);
  const later = plan(after + day);
  assert.equal(later[0].waiting, false);
  const round = startRevisit(later, [word], after + day);
  assert.equal(round.questions.length, 1);
  const result = gradePractice(round, [word], DEFAULT_LEARNING_STATS, 'lucid', after + day);
  log.push(result.round.session);
  assert.ok(result.round.session.completedAt);
  assert.equal(result.stats.correctReviews, 1);
  assert.deepEqual(plan(after + day), []);
});

test('editing away a sentence falls back within a skill or leaves usage for later', () => {
  const gone = { ...other, word: 'harbour', contextSentence: undefined };
  const log = session(before, ['context', false], ['builder', false]);
  for (const attempt of log.attempts) attempt.word = gone.word;
  const [row] = planRevisit(wordActivity([gone], [log], after).revisit);
  assert.deepEqual(row.drills, ['typing']);
  assert.equal(row.needsSentence, true);
  const edited = { ...gone, contextSentence: 'Ships enter the harbour.' };
  const [updated] = planRevisit(wordActivity([edited], [log], after).revisit);
  assert.deepEqual(updated.drills, ['context', 'builder']);
  assert.equal(updated.needsSentence, false);
});

test('a follow-up gives six words a turn and leaves room for all six retries', () => {
  const words = Array.from({ length: 7 }, (_, index) => ({ ...other, word: 'term' + index }));
  const log: PracticeSession[] = words.map((item, i) => ({
    ...session(before + i),
    attempts: (['meaning', 'typing'] as const).map((kind) => ({
      word: item.word,
      kind,
      correct: false,
      retry: false,
    })),
  }));
  const rows = planRevisit(wordActivity(words, log, after).revisit);
  let round = startRevisit(rows, words, after);
  assert.equal(new Set(round.questions.map((q) => q.word)).size, 6);
  assert.ok(round.questions.every((q) => q.kind === 'typing'));
  for (let i = 0; i < 12; i++) {
    round = gradePractice(round, words, DEFAULT_LEARNING_STATS, '', after + i).round;
  }
  assert.ok(round.session.completedAt);
  assert.equal(round.session.attempts.filter((a) => a.retry).length, 6);
  assert.ok(practiceSchema.safeParse([round.session]).success);
});

test('focus selection prioritizes overdue reviews and recent saves without mutating the library', () => {
  const review = { ...word, srs: { ...createInitialSRS(before), status: 'review' as const } };
  const later = { ...review, srs: { ...review.srs, dueAt: after + day } };
  const list = [other, review];
  assert.equal(focusWord(list, after), review);
  assert.deepEqual(list, [other, review]);
  assert.equal(focusWord(list, after, 'lucid'), other);
  assert.equal(focusWord([later, other], after), other);
  assert.equal(focusWord([word, other], after), other);
  assert.equal(focusWord([{ ...other, deletedAt: after }], after), undefined);
});

test('a focus set keeps the current word, then takes up to two distinct due or new words', () => {
  const scheduled = (name: string, dueAt: number) => ({
    ...word,
    word: name,
    srs: { ...createInitialSRS(before), status: 'review' as const, dueAt },
  });
  const current = scheduled('lucid', after + day);
  const future = scheduled('quiet', after + 100);
  const oldest = scheduled('glide', before);
  const recent = scheduled('eager', after);
  const removed = { ...oldest, word: 'deleted', deletedAt: before };
  const fresh = { ...other, word: 'glow' };
  const items = [current, fresh, removed, recent, future, oldest];
  assert.deepEqual(focusSet(items, current, after), [current, oldest, recent]);
  assert.deepEqual(focusSet([current, fresh, future, recent], current, after), [
    current,
    recent,
    fresh,
  ]);
  assert.deepEqual(focusSet([current, word, future, removed], current, after), [current]);
  assert.equal(focusWord([current, future], after, 'lucid'), undefined);
  assert.equal(focusWord([current, future], after), future);
  assert.equal(focusWord([current, future], after + 100, 'lucid'), future);
  assert.deepEqual(focusSet([current, fresh, { ...fresh, word: 'GLOW' }], current, after), [
    current,
    fresh,
  ]);
});

test('one word can be learned, recalled and used without storing the answers or giving extra intervals', () => {
  const initial = startWordPractice(word, [word, other], {}, before);
  assert.deepEqual(
    initial.questions.map((q) => q.kind),
    ['meaning', 'context', 'phrase'],
  );
  const recall = initial.questions[1];
  assert.match(initial.questions[2].tip!, /describes a noun/);
  assert.equal(recall.prompt, 'A _____ line, a _____ explanation.');
  assert.equal(recall.hint, 'A _____ account is clear.');
  let round = initial,
    saved = [word, other],
    stats = DEFAULT_LEARNING_STATS;
  for (const drill of initial.questions) {
    const result = gradePractice(round, saved, stats, drill.answer, after);
    round = result.round;
    saved = result.savedWords;
    stats = result.stats;
  }
  assert.ok(round.session.completedAt);
  assert.equal(stats.correctReviews, 3);
  assert.equal(saved[0].srs?.repetitions, 1);
  assert.equal(saved[1], other);
  assert.ok(practiceSchema.safeParse([round.session]).success);
  assert.doesNotMatch(JSON.stringify(round.session), /explanation|account|prompt|answer|tip|noun/);
  assert.deepEqual(wordProgress(saved, [round.session], before).get('lucid'), {
    meaning: 'first',
    recall: 'first',
    usage: 'first',
  });
});

test('due review starts hidden, even without matching practice history, and missing examples fall back to typing', () => {
  const review = { ...word, srs: { ...createInitialSRS(before), status: 'learning' as const } };
  const due = startWordPractice(review, [review], {}, after).questions;
  assert.equal(due[0].kind, 'context');
  assert.doesNotMatch(due[0].prompt, /lucid/i);
  const single = startWordPractice(other, [other], {}, after).questions;
  assert.deepEqual(
    single.map((q) => q.kind),
    ['meaning', 'typing'],
  );
  assert.ok(single[0].choices.length > 1);
  assert.ok(single[0].choices.includes(single[0].answer));
  const ordinary = { ...other, word: 'coast', contextSentence: 'We went to the coast.' };
  const first = startWordPractice(
    ordinary,
    [ordinary],
    { meaning: 'first', recall: 'first' },
    after,
  );
  assert.equal(first.questions[0].kind, 'builder');
  const known = startWordPractice(
    ordinary,
    [ordinary],
    { meaning: 'first', recall: 'first', usage: 'first' },
    after,
  );
  assert.deepEqual(
    known.questions.map((q) => q.kind),
    ['context'],
  );
  assert.throws(
    () => startWordPractice({ ...other, deletedAt: after }, [other], {}),
    /Save a word/,
  );
});
