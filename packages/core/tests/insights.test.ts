import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LEARNING_STATS,
  alphabet,
  describeInterval,
  tilesInOrder,
  gradeMatch,
  gradePractice,
  learningProgress,
  levelProgress,
  mergeStats,
  practiceSchema,
  rateCard,
  recallChance,
  records,
  reviewForecast,
  reviewLog,
  scoreAnswer,
  startMatch,
  startPractice,
  statsSchema,
  studyCalendar,
  sumXp,
  weekRecap,
  wordActivity,
  wordSources,
  type SavedWord,
} from '../src/index.ts';

const day = 86_400_000;
const now = new Date(2026, 2, 11, 12).getTime(); // A Wednesday
const list = ['amber', 'brisk', 'candid', 'deft', 'elude', 'frugal', 'glean'];
const words: SavedWord[] = list.map((word, i) => ({
  word,
  phonetic: null,
  partOfSpeech: 'adjective',
  definition: 'Meaning number ' + i,
  savedAt: now - (i + 1) * day,
  example: `They called it ${word} on a cold morning.`,
}));
const total = (lines: ReturnType<typeof scoreAnswer>) => sumXp(lines);

test('XP rewards recall and long gaps, and never rewards grinding or a flattering rating', () => {
  assert.equal(total(scoreAnswer({ kind: 'meaning', correct: true })), 10);
  assert.equal(total(scoreAnswer({ kind: 'typing', correct: true })), 15);
  assert.equal(total(scoreAnswer({ kind: 'typing', correct: true, hint: true })), 10);
  assert.equal(total(scoreAnswer({ kind: 'typing', correct: true, days: 30, run: 3 })), 38);
  assert.equal(total(scoreAnswer({ kind: 'typing', correct: true, days: 30, repeat: true })), 3);
  assert.equal(total(scoreAnswer({ kind: 'typing', correct: true, retry: true, days: 30 })), 5);
  assert.equal(total(scoreAnswer({ kind: 'typing', correct: false })), 0);
  assert.equal(
    total(scoreAnswer({ kind: 'card', correct: false })),
    total(scoreAnswer({ kind: 'card', correct: true })),
  );
});

test('levels need a little more each time and carry a rank', () => {
  assert.deepEqual(levelProgress(0), {
    xp: 0,
    level: 1,
    title: 'Explorer',
    levelSize: 100,
    xpInLevel: 0,
    xpToNext: 100,
  });
  assert.equal(levelProgress(99).level, 1);
  assert.equal(levelProgress(100).level, 2);
  assert.equal(levelProgress(224).level, 2);
  assert.equal(levelProgress(225).title, 'Reader');
});

test('a round records its evidence and its XP matches the learning stats', () => {
  const reviewed = words.map((w) => ({
    ...w,
    srs: {
      ease: 2.5,
      interval: 8,
      repetitions: 2,
      lapses: 0,
      dueAt: now - day,
      lastReviewedAt: now - 9 * day,
      status: 'review' as const,
    },
  }));
  let round = startPractice(reviewed, 'typing', [], now);
  let state = { savedWords: reviewed, stats: { ...DEFAULT_LEARNING_STATS, dailyGoal: 7 } };
  let earned = 0;
  for (const question of round.questions) {
    const result = gradePractice(
      round,
      state.savedWords,
      state.stats,
      question.answer,
      now,
      Math.random,
      { ms: 999_999 },
    );
    earned += sumXp(result.xp);
    round = result.round;
    state = result;
  }
  const { attempts } = round.session;
  assert.ok(practiceSchema.safeParse([round.session]).success);
  assert.ok(statsSchema.safeParse(state.stats).success);
  assert.deepEqual(attempts[0], {
    word: attempts[0].word,
    kind: 'typing',
    correct: true,
    retry: false,
    at: now,
    days: 9,
    ms: 120_000,
    xp: 25,
  });
  // 7 answers after nine days, five of them in a run, a perfect round and the goal.
  assert.equal(earned, 7 * 25 + 5 * 3 + 15 + 20);
  assert.equal(sumXp(attempts.map((a) => ({ xp: a.xp! }))), earned);
  assert.equal(learningProgress(state.stats, now).xp, earned);
  assert.equal(state.stats.activity!.at(-1)!.xp, earned);
  assert.equal(state.stats.activity!.at(-1)!.goal, true);
  assert.deepEqual(mergeStats(state.stats, state.stats), state.stats);
  const found = records(state.savedWords, state.stats, [round.session]);
  assert.equal(found.memory?.days, 9);
  assert.equal(found.best?.reviews, 7);
  const recap = weekRecap(state.savedWords, state.stats, [round.session], now);
  assert.equal(recap.remembered, 7);
  assert.equal(recap.longest?.days, 9);
  assert.equal(recap.now.reviews, 7);
});

test('flashcards are logged for the word without counting as a tested skill', () => {
  const stats = DEFAULT_LEARNING_STATS;
  const first = rateCard(undefined, words[0], words, stats, 'again', now, { ms: 2500 });
  const second = rateCard(
    first.session,
    words[1],
    first.savedWords,
    first.stats,
    'good',
    now + 5000,
  );
  assert.ok(practiceSchema.safeParse([second.session]).success);
  assert.equal(second.stats.totalReviews, 2);
  assert.equal(second.stats.correctReviews, 1);
  assert.equal(second.stats.xp, 10);
  const { skills, history } = wordActivity(second.savedWords, [second.session], now);
  assert.equal(skills.size + history.size, 0);
  const log = reviewLog(second.savedWords, [second.session]);
  assert.equal(log.get('amber')?.[0].ms, 2500);
  assert.equal(log.get('amber')?.[0].correct, false);
});

test('a matching round is saved whole, with a retry for every mismatched word', () => {
  const round = startMatch(words, now);
  assert.equal(round.questions.length, 6);
  const pairs = round.questions.map((q, i) => ({ word: q.word, missed: i === 2, ms: 1500 }));
  const result = gradeMatch(round, pairs, words, DEFAULT_LEARNING_STATS, 21_400, now);
  const { session } = result.round;
  assert.ok(practiceSchema.safeParse([session]).success);
  assert.equal(session.attempts.length, 7);
  assert.equal(session.attempts.filter((a) => a.retry && a.correct).length, 1);
  assert.equal(result.stats.totalReviews, 7);
  assert.equal(result.stats.xp, sumXp(result.xp));
  assert.equal(records(words, result.stats, [session]).match?.ms, 21_400);
  assert.throws(() => startMatch(words.slice(0, 3), now), /Save 4 words/);
});

test('a sentence that was already built comes back with tiles that do not belong', () => {
  const done = {
    id: 'one',
    mode: 'builder' as const,
    startedAt: now - 1000,
    attempts: [{ word: 'amber', kind: 'builder' as const, correct: true, retry: false }],
  };
  const plain = startPractice(words, 'builder', [], now).questions[0];
  assert.equal(plain.decoys, undefined);
  const varied = [...words.slice(0, 1), { ...words[1], example: 'Walk with a brisk step.' }];
  const drill = startPractice(varied, 'builder', [done], now).questions.find(
    (q) => q.word === 'amber',
  )!;
  assert.equal(drill.decoys, 2);
  assert.equal(drill.choices.length, drill.answer.split(' ').length + 2);
  for (const token of drill.answer.split(' ')) assert.ok(drill.choices.includes(token));
});

test('the calendar, forecast, letters and sources describe the library as it is', () => {
  const calendar = studyCalendar(DEFAULT_LEARNING_STATS, words, now);
  assert.equal(calendar.length, 371);
  assert.equal(calendar.filter((d) => d.future).length, 4);
  assert.equal(
    calendar.reduce((sum, d) => sum + d.added, 0),
    words.length,
  );
  const srs = {
    ease: 2.5,
    interval: 10,
    repetitions: 2,
    lapses: 0,
    dueAt: now + 3 * day,
    lastReviewedAt: now - 7 * day,
    status: 'review' as const,
  };
  const saved = [
    { ...words[0], srs },
    { ...words[1], srs: { ...srs, dueAt: now - 4 * day } },
    { ...words[2], srs, deletedAt: now },
    words[3],
  ];
  const forecast = reviewForecast(saved, now);
  assert.deepEqual(
    forecast.slice(0, 4).map((d) => d.words.length),
    [1, 0, 0, 1],
  );
  assert.ok(Math.abs(recallChance(srs, srs.lastReviewedAt + 10 * day)! - 0.9) < 1e-9);
  assert.equal(recallChance(undefined, now), undefined);
  assert.equal(alphabet(words).filter((l) => l.words.length).length, 7);
  assert.deepEqual(
    wordSources([
      { ...words[0], sourceUrl: 'https://www.example.org/a' },
      { ...words[1], sourceUrl: 'https://example.org/b' },
      { ...words[2], sourceUrl: 'https://news.test/c' },
    ]).map((s) => [s.host, s.words.length]),
    [
      ['example.org', 2],
      ['news.test', 1],
    ],
  );
});

test('one misplaced tile leaves the rest of the sentence marked as right', () => {
  const answer = 'We amble along the river every Sunday.';
  const tiles = answer.split(' ');
  assert.deepEqual(tilesInOrder(tiles, answer), Array(7).fill(true));
  const slipped = [tiles[6], ...tiles.slice(0, 6)];
  assert.deepEqual(tilesInOrder(slipped, answer), [false, ...Array(6).fill(true)]);
  assert.deepEqual(tilesInOrder(['very', 'very', 'clear'], 'It was very clear'), [
    false,
    true,
    true,
  ]);
  assert.equal(describeInterval(1), '1 day');
  assert.equal(describeInterval(21), '3 weeks');
  assert.equal(describeInterval(0), '10 minutes');
});
