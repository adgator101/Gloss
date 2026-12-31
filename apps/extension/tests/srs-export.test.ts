import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_LEARNING_STATS,
  type LearningStats,
  type SavedWord,
} from '../src/types/wordType.ts';
import {
  exportSavedWords,
  formatSavedWordsAnkiTsv,
  formatSavedWordsCsv,
  formatSavedWordsJson,
  neutralizeCsvCell,
  parseImportedWords,
} from '../src/services/exportService.ts';
import {
  computeWordStats,
  createInitialSRS,
  formatInterval,
  generateQuizQuestions,
  getDueWords,
  getWordSRS,
  isDueForReview,
  reviewWordSRS,
  updateStatsAfterLookup,
  updateStatsAfterReview,
} from '../src/services/srsService.ts';
import { isTtsAvailable, resolveTtsLang, speakText, stopSpeaking } from '../src/services/ttsService.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const BASE_NOW = Date.UTC(2026, 5, 10, 12, 0, 0);

function makeWord(overrides: Partial<SavedWord> & Pick<SavedWord, 'word' | 'definition'>): SavedWord {
  return {
    phonetic: null,
    partOfSpeech: 'noun',
    savedAt: BASE_NOW - 10 * DAY_MS,
    ...overrides,
  };
}

describe('srsService SM-2 transitions', () => {
  it('creates expected initial SRS state', () => {
    const srs = createInitialSRS(BASE_NOW);
    assert.deepEqual(srs, {
      ease: 2.5,
      interval: 0,
      repetitions: 0,
      dueAt: BASE_NOW,
      lapses: 0,
      status: 'new',
    });
  });

  it('handles again rating by resetting reps, incrementing lapses, scheduling 10m, lowering ease', () => {
    const initial = {
      ease: 2.5,
      interval: 12,
      repetitions: 3,
      dueAt: BASE_NOW,
      lapses: 1,
      status: 'review' as const,
    };
    const next = reviewWordSRS(initial, 'again', BASE_NOW);
    assert.equal(next.repetitions, 0);
    assert.equal(next.lapses, 2);
    assert.equal(next.interval, 0);
    assert.equal(next.dueAt, BASE_NOW + 10 * MINUTE_MS);
    assert.equal(next.ease, 2.3);
    assert.equal(next.status, 'relearning');
    assert.equal(next.lastReviewedAt, BASE_NOW);
  });

  it('enforces ease floor of 1.3 on repeated again/hard ratings', () => {
    let srs = createInitialSRS(BASE_NOW);
    for (let i = 0; i < 12; i += 1) {
      srs = reviewWordSRS(srs, 'again', BASE_NOW);
    }
    assert.equal(srs.ease, 1.3);

    const afterHard = reviewWordSRS(srs, 'hard', BASE_NOW);
    assert.equal(afterHard.ease, 1.3);
  });

  it('handles hard rating from rep 0 and later intervals', () => {
    const fromNew = reviewWordSRS(undefined, 'hard', BASE_NOW);
    assert.equal(fromNew.interval, 1);
    assert.equal(fromNew.ease, 2.35);
    assert.equal(fromNew.status, 'learning');
    assert.equal(fromNew.dueAt, BASE_NOW + DAY_MS);

    const fromLong = reviewWordSRS(
      {
        ease: 2.5,
        interval: 10,
        repetitions: 3,
        dueAt: BASE_NOW,
        lapses: 0,
        status: 'review',
      },
      'hard',
      BASE_NOW,
    );
    assert.equal(fromLong.interval, 12);
    assert.equal(fromLong.status, 'review');
    assert.equal(fromLong.ease, 2.35);
  });

  it('handles good rating progression 1d -> 6d -> interval*ease and mastered >= 21d', () => {
    const r1 = reviewWordSRS(undefined, 'good', BASE_NOW);
    assert.equal(r1.interval, 1);
    assert.equal(r1.repetitions, 1);
    assert.equal(r1.status, 'review');

    const r2 = reviewWordSRS(r1, 'good', BASE_NOW + DAY_MS);
    assert.equal(r2.interval, 6);
    assert.equal(r2.repetitions, 2);
    assert.equal(r2.status, 'review');

    const r3 = reviewWordSRS(r2, 'good', BASE_NOW + 7 * DAY_MS);
    assert.equal(r3.interval, 15);
    assert.equal(r3.repetitions, 3);
    assert.equal(r3.status, 'review');

    const r4 = reviewWordSRS(r3, 'good', BASE_NOW + 22 * DAY_MS);
    assert.equal(r4.interval, 38);
    assert.equal(r4.repetitions, 4);
    assert.equal(r4.status, 'mastered');
  });

  it('handles easy rating progression and enforces ease cap of 3.2', () => {
    const first = reviewWordSRS(undefined, 'easy', BASE_NOW);
    assert.equal(first.interval, 4);
    assert.equal(first.repetitions, 1);
    assert.equal(first.ease, 2.65);
    assert.equal(first.status, 'review');

    let srs = first;
    for (let i = 0; i < 10; i += 1) {
      srs = reviewWordSRS(srs, 'easy', BASE_NOW);
    }
    assert.equal(srs.ease, 3.2);
    assert.equal(srs.status, 'mastered');
  });

  it('formats intervals clearly', () => {
    assert.equal(formatInterval(0), '10m');
    assert.equal(formatInterval(0.003), '<10m');
    assert.equal(formatInterval(1), '1d');
    assert.equal(formatInterval(6), '6d');
    assert.equal(formatInterval(21), '3w');
    assert.equal(formatInterval(60), '2mo');
    assert.equal(formatInterval(365), '1y');
  });
});

describe('srsService due filtering, quiz, and stats', () => {
  it('excludes tombstoned words from isDueForReview, getDueWords, and computeWordStats', () => {
    const overdue = makeWord({
      word: 'lucid',
      definition: 'expressed clearly',
      srs: { ...createInitialSRS(BASE_NOW - 5 * DAY_MS), status: 'review', dueAt: BASE_NOW - 2 * DAY_MS },
    });
    const moreOverdue = makeWord({
      word: 'ephemeral',
      definition: 'lasting a very short time',
      srs: { ...createInitialSRS(BASE_NOW - 8 * DAY_MS), status: 'learning', dueAt: BASE_NOW - 4 * DAY_MS },
    });
    const deleted = makeWord({
      word: 'obsolete',
      definition: 'no longer produced',
      deletedAt: BASE_NOW - DAY_MS,
      srs: { ...createInitialSRS(BASE_NOW - 9 * DAY_MS), status: 'mastered', dueAt: BASE_NOW - 9 * DAY_MS },
    });
    const masteredFuture = makeWord({
      word: 'serene',
      definition: 'calm and peaceful',
      srs: { ...createInitialSRS(BASE_NOW), status: 'mastered', dueAt: BASE_NOW + 30 * DAY_MS },
    });
    const fresh = makeWord({ word: 'candid', definition: 'truthful and straightforward' });

    const words = [overdue, moreOverdue, deleted, masteredFuture, fresh];
    assert.equal(isDueForReview(deleted, BASE_NOW), false);
    assert.equal(isDueForReview(masteredFuture, BASE_NOW), false);
    assert.equal(isDueForReview(overdue, BASE_NOW), true);

    const due = getDueWords(words, BASE_NOW);
    assert.deepEqual(
      due.map((w) => w.word),
      ['ephemeral', 'lucid', 'candid'],
    );
    assert.equal(getWordSRS(fresh, BASE_NOW).status, 'new');

    const stats: LearningStats = {
      ...DEFAULT_LEARNING_STATS,
      streakDays: 4,
      longestStreakDays: 7,
      lastStudyDate: '2026-06-10',
      todayReviews: 5,
    };
    assert.deepEqual(computeWordStats(words, stats, BASE_NOW), {
      total: 4,
      due: 3,
      newCount: 1,
      learning: 1,
      mastered: 1,
      streak: 4,
      todayReviewed: 5,
    });
  });

  it('generates quiz questions including context cloze and handles small lists', () => {
    const oneWord = [makeWord({ word: 'solo', definition: 'alone' })];
    assert.deepEqual(generateQuizQuestions(oneWord), []);

    const words = [
      makeWord({
        word: 'lucid',
        definition: 'easy to understand',
        contextSentence: 'She gave a lucid explanation of the algorithm.',
      }),
      makeWord({
        word: 'terse',
        definition: 'sparing in the use of words',
        contextSentence: 'His terse reply ended the meeting quickly.',
      }),
      makeWord({
        word: 'vivid',
        definition: 'producing powerful feelings or clear images',
      }),
    ];

    const questions = generateQuizQuestions(words, 3, ['context', 'meaning', 'word'], () => 0.1);
    assert.equal(questions.length, 3);

    const clozeQuestion = questions.find((q) => q.type === 'context');
    assert.ok(clozeQuestion, 'expected a context cloze question');
    assert.ok(clozeQuestion.prompt.includes('_____'));
    assert.equal(clozeQuestion.prompt.toLowerCase().includes(clozeQuestion.correctAnswer.toLowerCase()), false);

    for (const q of questions) {
      assert.ok(q.options.includes(q.correctAnswer));
      assert.equal(new Set(q.options.map((o) => o.toLowerCase())).size, q.options.length);
      assert.ok(q.options.length >= 2 && q.options.length <= 4);
    }
  });

  it('tracks streaks, day rollover, and streak reset cleanly without double-counting', () => {
    const day1 = Date.UTC(2026, 5, 1, 9, 0, 0);
    const day2 = Date.UTC(2026, 5, 2, 10, 0, 0);
    const day5 = Date.UTC(2026, 5, 5, 10, 0, 0);

    let stats = updateStatsAfterLookup(DEFAULT_LEARNING_STATS, day1);
    assert.equal(stats.totalLookups, 1);
    assert.equal(stats.todayLookups, 1);
    assert.equal(stats.streakDays, 1);

    stats = updateStatsAfterReview(stats, 'good', day1);
    assert.equal(stats.totalReviews, 1);
    assert.equal(stats.correctReviews, 1);
    assert.equal(stats.todayReviews, 1);
    assert.equal(stats.streakDays, 1);

    stats = updateStatsAfterLookup(stats, day2);
    assert.equal(stats.streakDays, 2);
    assert.equal(stats.todayLookups, 1);
    assert.equal(stats.todayReviews, 0);

    stats = updateStatsAfterReview(stats, 'again', day2);
    assert.equal(stats.streakDays, 2);
    assert.equal(stats.longestStreakDays, 2);
    assert.equal(stats.totalReviews, 2);
    assert.equal(stats.correctReviews, 1);
    assert.equal(stats.todayReviews, 1);

    // Missed 2 days -> streak resets to 1 on next activity
    stats = updateStatsAfterReview(stats, 'easy', day5);
    assert.equal(stats.streakDays, 1);
    assert.equal(stats.longestStreakDays, 2);
    assert.equal(stats.todayReviews, 1);

    // If queried after missing more days, computeWordStats reports streak 0
    const staleStats = computeWordStats([], stats, day5 + 3 * DAY_MS);
    assert.equal(staleStats.streak, 0);
    assert.equal(staleStats.todayReviewed, 0);
  });
});

describe('exportService security and round-trips', () => {
  it('neutralizes CSV formula injection triggers', () => {
    assert.equal(neutralizeCsvCell('=cmd|\' /C calc\'!A0'), '\'=cmd|\' /C calc\'!A0');
    assert.equal(neutralizeCsvCell('+1+1'), '\'+1+1');
    assert.equal(neutralizeCsvCell('-2+3'), '\'-2+3');
    assert.equal(neutralizeCsvCell('@SUM(A1:A2)'), '\'@SUM(A1:A2)');
    assert.equal(neutralizeCsvCell('\tbar'), '\'\tbar');
    assert.equal(neutralizeCsvCell('\rbaz'), '\'\rbaz');
    assert.equal(neutralizeCsvCell('  =hidden'), '\'  =hidden');
    assert.equal(neutralizeCsvCell("'tis"), "'tis");
    assert.equal(neutralizeCsvCell('plain word'), 'plain word');
  });

  it('excludes tombstones from CSV, Anki TSV, and JSON exports', () => {
    const active = makeWord({
      word: 'eloquent',
      phonetic: '/ˈel.ə.kwənt/',
      partOfSpeech: 'adjective',
      definition: 'fluent or persuasive, with "style"',
      example: 'An eloquent speech\nwith a newline.',
      contextSentence: '=SUM(1,2)',
      tags: ['rhetoric', 'c1 vocab'],
      notes: 'Remember\ttab',
      sourceUrl: 'https://example.com/article',
      savedAt: BASE_NOW,
    });
    const tombstoned = makeWord({
      word: 'deletedword',
      definition: 'should not export',
      deletedAt: BASE_NOW,
    });

    const csv = formatSavedWordsCsv([active, tombstoned]);
    assert.ok(csv.includes('eloquent'));
    assert.equal(csv.includes('deletedword'), false);
    assert.ok(csv.includes('"\'=SUM(1,2)"'));

    const tsv = formatSavedWordsAnkiTsv([active, tombstoned]);
    const tsvLines = tsv.split('\n');
    assert.equal(tsvLines.length, 1);
    const cols = tsvLines[0].split('\t');
    assert.equal(cols.length, 3);
    assert.equal(cols[0], 'eloquent [/ˈel.ə.kwənt/]');
    assert.equal(cols[1].includes('\n'), false);
    assert.equal(cols[1].includes('\t'), false);
    assert.ok(cols[1].includes('Remember tab'));
    assert.equal(cols[2], 'rhetoric c1_vocab');

    const json = formatSavedWordsJson([active, tombstoned]);
    const parsedJson = JSON.parse(json) as { version: number; savedWords: SavedWord[] };
    assert.equal(parsedJson.version, 1);
    assert.equal(parsedJson.savedWords.length, 1);
    assert.equal(parsedJson.savedWords[0].word, 'eloquent');

    const wrapped = exportSavedWords([active], 'anki-tsv');
    assert.equal(wrapped.extension, 'tsv');
    assert.equal(wrapped.mimeType, 'text/tab-separated-values;charset=utf-8');
  });

  it('round-trips JSON and CSV through parseImportedWords and preserves real apostrophes', () => {
    const words = [
      makeWord({
        word: "'tis",
        phonetic: '/tɪz/',
        partOfSpeech: 'contraction',
        definition: 'it is, commonly used in poetry',
        example: 'Line one,\nline two.',
        contextSentence: '=danger',
        tags: ['archaic', 'poetry'],
        notes: 'Keep apostrophe intact',
        sourceUrl: 'https://example.com',
        savedAt: BASE_NOW,
      }),
      makeWord({
        word: 'nuance',
        phonetic: null,
        partOfSpeech: 'noun',
        definition: 'a subtle difference in meaning',
        savedAt: BASE_NOW,
      }),
    ];

    const csv = formatSavedWordsCsv(words);
    const fromCsv = parseImportedWords(csv);
    assert.equal(fromCsv.error, undefined);
    assert.equal(fromCsv.skipped, 0);
    assert.equal(fromCsv.words.length, 2);
    assert.equal(fromCsv.words[0].word, "'tis");
    assert.equal(fromCsv.words[0].contextSentence, '=danger');
    assert.equal(fromCsv.words[0].example, 'Line one,\nline two.');
    assert.deepEqual(fromCsv.words[0].tags, ['archaic', 'poetry']);

    const json = formatSavedWordsJson(words);
    const fromJson = parseImportedWords(json);
    assert.equal(fromJson.error, undefined);
    assert.equal(fromJson.skipped, 0);
    assert.equal(fromJson.words.length, 2);
    assert.equal(fromJson.words[1].word, 'nuance');

    // Array JSON + case-insensitive deduplication + invalid entry skipping
    const rawArray = JSON.stringify([
      { word: 'Alpha', definition: 'first', savedAt: 1000 },
      { word: 'alpha', definition: 'first updated', savedAt: 2000 },
      { word: 'missingDef' },
      null,
    ]);
    const fromArray = parseImportedWords(rawArray);
    assert.equal(fromArray.error, undefined);
    assert.equal(fromArray.words.length, 1);
    assert.equal(fromArray.words[0].definition, 'first updated');
    assert.equal(fromArray.skipped, 3);
  });

  it('round-trips formula guards and literal apostrophes through CSV', () => {
    for (const notes of ['  =sum', "'=literal", "''+literal", "'tis", 'two "quotes"']) {
      const result = parseImportedWords(formatSavedWordsCsv([makeWord({ word: 'one', definition: 'first', notes })]));
      assert.equal(result.words[0]?.notes, notes.trim());
    }
  });

  it('rejects incomplete CSV without merging rows and preserves inch marks', () => {
    const header = 'Word,Definition\n';
    const broken = parseImportedWords(header + 'one,first\ntwo,"second\nthree,third');
    assert.match(broken.error ?? '', /unclosed/i);
    assert.deepEqual(broken.words, []);
    const valid = parseImportedWords(header + 'inch,1" long\r\nfoot,12 inches');
    assert.deepEqual(valid.words.map((word) => word.definition), ['1" long', '12 inches']);
  });

  it('returns clean errors for malformed import data', () => {
    assert.ok(parseImportedWords('   ').error);
    assert.ok(parseImportedWords('{not valid json').error);
    assert.ok(parseImportedWords('{"foo": 123}').error);
    assert.ok(parseImportedWords('ColA,ColB\n1,2').error);
  });
});

describe('ttsService in Node environment', () => {
  it('safely reports unavailable and maps accents to BCP-47 tags', () => {
    assert.equal(isTtsAvailable(), false);
    assert.equal(speakText('hello', { accent: 'us' }), false);
    assert.doesNotThrow(() => stopSpeaking());
    assert.equal(resolveTtsLang('us'), 'en-US');
    assert.equal(resolveTtsLang('uk'), 'en-GB');
    assert.equal(resolveTtsLang('any'), 'en');
    assert.equal(resolveTtsLang('us', 'fr-FR'), 'fr-FR');
  });
});
