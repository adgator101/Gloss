import { UserError } from './errors.ts';
import {
  buildContextCloze,
  getDueWords,
  getWordSRS,
  pickDistinctOptions,
  scheduleReview,
  shuffle,
  updateStatsAfterReview,
} from './srsService.ts';
import { practiceKey, type DrillKind, type PracticeSession } from './practiceLog.ts';
import { drillSkill, wordActivity, type WordProgress } from './wordProgress.ts';
import { dayIndex, reachesGoal, studyDay } from './progress.ts';
import { GOAL_XP, PERFECT_XP, scoreAnswer, sumXp, type XpLine } from './xp.ts';
import type { LearningStats, SavedWord, SRSRating } from './wordType.ts';

type Random = () => number;
export interface Drill {
  kind: DrillKind;
  word: string;
  prompt: string;
  answer: string;
  choices: string[];
  source?: 'reading' | 'example';
  partOfSpeech?: string;
  retry?: boolean;
  hint?: string;
  tip?: string;
  // Tiles in the bank that don't belong to the sentence.
  decoys?: number;
}

export interface PracticeRound {
  session: PracticeSession;
  questions: Drill[];
}

const mix: DrillKind[] = [
  'meaning',
  'context',
  'typing',
  'builder',
  'phrase',
  'word',
  'form',
  'typing',
];

// Curated families supply real alternatives. Guessing suffixes produces nonwords.
const families = [
  'lucid lucidity lucidly',
  'deft deftness deftly',
  'nuance nuanced nuances',
  'linger lingering lingered',
  'glean gleaned gleaning',
  'act action active actively',
  'achieve achievement achievable',
  'adapt adaptation adaptable adaptively',
  'analyse analysis analytical analytically',
  'benefit beneficial beneficially',
  'care careful carefully carelessness',
  'choose choice chosen',
  'clear clarity clearly',
  'confident confidence confidently',
  'create creation creative creatively',
  'decide decision decisive decisively',
  'define definition definite definitely',
  'describe description descriptive descriptively',
  'differ difference different differently',
  'easy ease easily',
  'educate education educational educationally',
  'effect effective effectively',
  'efficient efficiency efficiently',
  'explain explanation explanatory',
  'express expression expressive expressively',
  'fluent fluency fluently',
  'happy happiness happily',
  'help helpful helpfully helpfulness',
  'imagine imagination imaginative imaginatively',
  'improve improvement improved',
  'important importance importantly',
  'inform information informative',
  'know knowledge knowledgeable',
  'learn learning learned learner',
  'natural nature naturally',
  'patient patience patiently',
  'possible possibility possibly',
  'precise precision precisely',
  'quick quickness quickly',
  'quiet quietness quietly',
  'read reader reading readable',
  'real reality really',
  'recognize recognition recognizable',
  'relate relation related relative relatively',
  'rely reliance reliable reliably',
  'resilient resilience resiliently',
  'respond response responsive',
  'significant significance significantly',
  'simple simplicity simply simplify',
  'slow slowly slowness',
  'solve solution solvable',
  'strong strength strengthen strongly',
  'succeed success successful successfully',
  'think thought thoughtful thoughtfully',
  'understand understanding understandable understandably',
  'use useful usefully usefulness',
  'vary variation various variously',
  'write writing writer written',
].map((row) => row.split(' '));

const pairs: Record<string, [prompt: string, answer: string, distractors: string[], tip: string]> =
  {
    reluctant: [
      'I was reluctant _____ on more work before the deadline.',
      'to take',
      ['taking', 'for taking'],
      'Use “reluctant to” before a verb when someone hesitates to do something.',
    ],
    lucid: [
      'She gave a lucid _____ of a difficult idea.',
      'explanation',
      ['explain', 'explaining'],
      '“Lucid” describes a noun. A lucid explanation makes a difficult idea clear.',
    ],
    nuance: [
      'The translator caught every nuance _____ the original text.',
      'of',
      ['at', 'onto'],
      'Use “a nuance of” to point out a small detail in someone’s words or tone.',
    ],
    deft: [
      'With a deft _____ of the wrist, she turned the key.',
      'flick',
      ['flicks', 'flicked'],
      'A “deft flick” is a quick, skilful movement. Here “flick” names the movement.',
    ],
    vivid: [
      'I still have a vivid _____ of that day.',
      'memory',
      ['remember', 'memorable'],
      'A “vivid memory” is so clear that you can picture the experience again.',
    ],
    subtle: [
      'There’s a subtle difference _____ the two colours.',
      'between',
      ['at', 'on'],
      'Use “a difference between” when naming the two things you compare.',
    ],
    persuade: [
      'I managed to persuade my friends _____ with me.',
      'to come',
      ['coming', 'for coming'],
      'Put the person after “persuade”, then use “to” and a verb.',
    ],
    adapt: [
      'I had to adapt _____ a new sleep schedule.',
      'to',
      ['at', 'of'],
      'Use “adapt to” before the situation you are getting used to.',
    ],
    decision: [
      'We need to _____ a decision today.',
      'make',
      ['do', 'build', 'bring'],
      'Pair “make” with “a decision” when you choose what to do.',
    ],
    attention: [
      'Please _____ attention to the last line.',
      'pay',
      ['spend', 'give away', 'cost'],
      '“Pay attention to” introduces the thing you should focus on.',
    ],
    progress: [
      'We can _____ progress with daily practice.',
      'make',
      ['do', 'set', 'give'],
      'Use “make progress” to describe improvement. You can make a little progress every day.',
    ],
    evidence: [
      'The researchers found _____ evidence for the theory.',
      'strong',
      ['loud', 'tall', 'wide'],
      '“Strong evidence” gives you good reasons to believe something.',
    ],
    responsibility: [
      'She agreed to _____ responsibility for the project.',
      'take',
      ['do', 'make', 'wear'],
      'Use “take responsibility for” when someone agrees to be in charge of something.',
    ],
    rain: [
      'The match was cancelled because of _____ rain.',
      'heavy',
      ['strong', 'tall', 'deep'],
      '“Heavy rain” means a lot of rain falling in a short time.',
    ],
    mistake: [
      'Anyone can _____ a mistake.',
      'make',
      ['do', 'set', 'hold'],
      'Use “make a mistake” when you do something incorrectly.',
    ],
    conclusion: [
      'What conclusion can we _____ from this?',
      'draw',
      ['pull', 'carry', 'collect'],
      'You “draw a conclusion” when you work out what the evidence means.',
    ],
    risk: [
      'Would you _____ the risk?',
      'take',
      ['make', 'do', 'perform'],
      'To “take a risk” is to act even though something might go wrong.',
    ],
    effort: [
      'They made a _____ effort to finish on time.',
      'real',
      ['tall', 'wide', 'long'],
      'A “real effort” means someone tried hard.',
    ],
    deadline: [
      'We worked late to _____ the deadline.',
      'meet',
      ['greet', 'arrive', 'do'],
      'You “meet a deadline” when you finish by the agreed time.',
    ],
    aware: [
      'She was _____ aware of the danger.',
      'fully',
      ['greatly', 'hard', 'heavily'],
      '“Fully” means completely. Use “aware of” before the thing someone knows about.',
    ],
    advice: [
      'Could you _____ me some advice?',
      'give',
      ['say', 'tell', 'do'],
      'You “give someone advice” when you suggest what they could do.',
    ],
    glean: [
      'What could you glean _____ the report?',
      'from',
      ['by', 'at', 'toward'],
      '“Glean information from” names the source you learned it from.',
    ],
    linger: [
      'The smell of cinnamon can linger _____ the air.',
      'in',
      ['at', 'onto', 'along'],
      'A smell that “lingers in the air” stays there after its source has gone.',
    ],
  };

type Option = Pick<SavedWord, 'word' | 'definition' | 'partOfSpeech'>;

const fillers: Option[] = [
  ['noun', 'lantern', 'A portable lamp with a protective case.'],
  ['noun', 'harbor', 'A sheltered place for ships.'],
  ['noun', 'glimpse', 'A brief look at something.'],
  ['noun', 'burden', 'A heavy load or responsibility.'],
  ['verb', 'wander', 'To walk with no fixed destination.'],
  ['verb', 'mend', 'To repair something that is broken.'],
  ['verb', 'borrow', 'To take something with permission and return it later.'],
  ['verb', 'scatter', 'To spread things in different directions.'],
  ['adjective', 'brittle', 'Easily broken into pieces.'],
  ['adjective', 'eager', 'Keen to do or have something.'],
  ['adjective', 'generous', 'Willing to give more than expected.'],
  ['adjective', 'curious', 'Interested in learning more about something.'],
  ['adverb', 'seldom', 'Only on rare occasions.'],
  ['adverb', 'politely', 'In a way that shows respect.'],
  ['adverb', 'gradually', 'By small steps over time.'],
  ['adverb', 'deliberately', 'With a clear intention.'],
].map(([partOfSpeech, word, definition]) => ({ partOfSpeech, word, definition }));

// Avoid giving away a meaning by offering only one adjective among nouns
// and verbs. Prefer familiar vocabulary within the same part of speech.
function matchingOptions(
  target: Option,
  pool: Option[],
  field: 'word' | 'definition',
  limit: number,
  rng: Random,
) {
  const part = practiceKey(target.partOfSpeech);
  const matches = (item: Option) => part && practiceKey(item.partOfSpeech) === part;
  const choices = [target[field]];
  const words = new Set([practiceKey(target.word)]);
  const definitions = new Set([practiceKey(target.definition)]);
  for (const group of [pool.filter(matches), fillers.filter(matches), pool, fillers]) {
    for (const candidate of shuffle(group, rng)) {
      const word = practiceKey(candidate.word);
      const definition = practiceKey(candidate.definition);
      if (!word || !definition || words.has(word) || definitions.has(definition)) continue;
      words.add(word);
      definitions.add(definition);
      choices.push(candidate[field]);
      if (choices.length === limit) return shuffle(choices, rng);
    }
  }
  return shuffle(choices, rng);
}

function scramble(sentence: string, rng: Random) {
  const tokens = sentence.split(' ');
  const tiles = shuffle(tokens, rng);
  if (tiles.join(' ') === sentence) tiles.push(tiles.shift()!);
  return tiles;
}

const plain = (token: string) => token.replace(/[^\p{L}\p{M}’'-]/gu, '').toLowerCase();

function addDecoys(drill: Drill, pool: SavedWord[], rng: Random): Drill {
  const used = new Set(drill.choices.map(plain));
  const spare = new Set<string>();
  for (const word of shuffle(pool, rng)) {
    for (const token of (word.contextSentence || word.example || '').split(/\s+/u)) {
      const text = plain(token);
      if (text.length > 2 && !used.has(text) && text !== practiceKey(word.word)) spare.add(text);
    }
    if (spare.size > 12) break;
  }
  const extra = shuffle([...spare], rng).slice(0, 2);
  return extra.length
    ? { ...drill, choices: shuffle([...drill.choices, ...extra], rng), decoys: extra.length }
    : drill;
}

function sentenceFor(target: SavedWord, kind: DrillKind) {
  for (const source of ['reading', 'example'] as const) {
    const text = (source === 'reading' ? target.contextSentence : target.example)
      ?.trim()
      .replace(/\s+/gu, ' ');
    if (!text || text.length > 500 || text.includes('_____')) continue;
    const cloze = buildContextCloze(target.word, text);
    if (!cloze) continue;
    if (kind === 'builder') {
      const tokens = text.split(' ');
      if (tokens.length < 3 || tokens.length > 18 || new Set(tokens).size < 2) continue;
    }
    return { text, source, cloze };
  }
}

// Only ask about a pairing that actually appeared next to the word. Preserve
// punctuation and avoid treating articles as a useful collocation.
function pairedWord(text: string, word: string) {
  const tokens = [...text.matchAll(/[\p{L}\p{M}]+(?:[’'-][\p{L}\p{M}]+)*/gu)];
  const i = tokens.findIndex((m) => practiceKey(m[0]) === practiceKey(word));
  if (i < 0) return;
  for (const j of [i + 1, i - 1]) {
    const candidate = tokens[j];
    if (
      !candidate ||
      /^(the|a|an|and|or|is|are|was|were|be|it|he|she|they|we|you|i|this|that|my|his|her|their|our|to)$/i.test(
        candidate[0],
      )
    )
      continue;
    const [left, right] = [tokens[Math.min(i, j)], tokens[Math.max(i, j)]];
    if (text.slice(left.index! + left[0].length, right.index!) !== ' ') continue;
    const answer = candidate[0];
    if (practiceKey(answer) === practiceKey(word)) continue;
    return {
      answer,
      prompt:
        text.slice(0, candidate.index) + '_____' + text.slice(candidate.index! + answer.length),
    };
  }
}

function makeDrill(
  kind: DrillKind,
  target: SavedWord,
  pool: SavedWord[],
  rng: Random,
  optionCount = 4,
): Drill | undefined {
  const { word, definition, partOfSpeech } = target;
  const key = practiceKey(word);
  const base = { kind, word, partOfSpeech, choices: [] as string[] };
  // Some saved definitions repeat the answer verbatim. Hide those mentions too.
  const clue = () => buildContextCloze(word, definition) ?? definition;
  if (kind === 'typing') return { ...base, prompt: clue(), answer: word };
  if (kind === 'meaning' || kind === 'word') {
    const field = kind === 'meaning' ? 'definition' : 'word';
    return {
      ...base,
      prompt: kind === 'meaning' ? word : clue(),
      answer: target[field],
      choices: matchingOptions(target, pool, field, optionCount, rng),
    };
  }
  if (kind === 'phrase' && Object.hasOwn(pairs, key)) {
    const [prompt, answer, others, tip] = pairs[key];
    return {
      ...base,
      prompt,
      answer,
      source: 'example',
      tip,
      choices: pickDistinctOptions(answer, others, 4, rng),
    };
  }
  const sentence = sentenceFor(target, kind);
  if (!sentence) return;
  const { source, cloze, text } = sentence;
  if (kind === 'context') return { ...base, prompt: cloze, answer: word, source, hint: clue() };
  if (kind === 'builder')
    return { ...base, prompt: word, answer: text, source, choices: scramble(text, rng) };
  if (kind === 'form') {
    const family = families.find((row) => row.includes(key));
    if (!family) return;
    return { ...base, source, prompt: cloze, answer: key, choices: shuffle(family, rng) };
  }
  const pair = pairedWord(text, word);
  if (!pair) return;
  const others = pool.map((w) => w.word).filter((w) => practiceKey(w) !== key);
  if (others.length < 3) others.push('very', 'through', 'clear', 'under');
  return { ...base, ...pair, source, choices: pickDistinctOptions(pair.answer, others, 4, rng) };
}

export function canBuildSentence(word: SavedWord) {
  return !word.deletedAt && !!sentenceFor(word, 'builder');
}

// A saved sentence can change between a miss and its follow-up. Prefer the
// original exercise, then another prompt that tests the same skill.
function usageKind(item: SavedWord, preferred: DrillKind) {
  for (const kind of new Set<DrillKind>([preferred, 'builder', 'form', 'phrase'])) {
    if (kind === 'builder' && canBuildSentence(item)) return kind;
    const key = practiceKey(item.word);
    if (kind === 'phrase' && Object.hasOwn(pairs, key)) return kind;
    const sentence = sentenceFor(item, kind);
    if (!sentence) continue;
    if (kind === 'form' && families.some((family) => family.includes(key))) return kind;
    if (kind === 'phrase' && pairedWord(sentence.text, item.word)) return kind;
  }
}

export function planRevisit(revisit: ReturnType<typeof wordActivity>['revisit']) {
  return revisit.map((row) => {
    const { item, missed, readyForLater } = row;
    const drills: DrillKind[] = [];
    // The same typed answer can cover both recall and retention. Never
    // present a second exercise just to check retention again today.
    const recall = missed.recall ?? (readyForLater ? missed.later : undefined);
    if (recall)
      drills.push(recall === 'context' && sentenceFor(item, 'context') ? 'context' : 'typing');
    if (missed.meaning) drills.push(missed.meaning);
    const usage = missed.usage && usageKind(item, missed.usage);
    if (usage) drills.push(usage);
    return {
      ...row,
      drills,
      waiting: !!missed.later && !readyForLater,
      needsSentence: !!missed.usage && !usage,
    };
  });
}

export type RevisitRow = ReturnType<typeof planRevisit>[number];

// Give each word one turn before a second skill, reserving a retry for
// every question within the existing 12-attempt limit.
export function revisitTargets(rows: RevisitRow[]) {
  const targets = rows.flatMap(({ item, drills }) =>
    drills.map((kind, position) => ({ item, kind, position })),
  );
  return targets
    .sort((a, b) => a.position - b.position)
    .slice(0, 6)
    .sort(
      (a, b) => Number(drillSkill(b.kind) === 'recall') - Number(drillSkill(a.kind) === 'recall'),
    );
}

export function startRevisit(
  rows: RevisitRow[],
  words: SavedWord[],
  now = Date.now(),
  rng: Random = Math.random,
): PracticeRound {
  const pool = words.filter((w) => !w.deletedAt);
  const questions = revisitTargets(rows).map(({ item, kind }) => {
    const word = pool.find((w) => w.word === item.word && w.savedAt === item.savedAt);
    const drill = word && makeDrill(kind, word, pool, rng);
    if (!drill)
      throw new UserError('This word changed. Open your latest practice results to try again.');
    return drill;
  });
  if (!questions.length) throw new UserError('No missed skills are ready to practice.');
  // Use the same encrypted attempts as short word rounds on Today.
  return {
    session: { id: crypto.randomUUID(), mode: 'daily', startedAt: now, attempts: [] },
    questions,
  };
}

// A short daily round about one word uses the same grading, encrypted log
// and bounded retries as the mixed session. Never invent a missing sentence.
export function startWordPractice(
  target: SavedWord,
  words: SavedWord[],
  progress: WordProgress,
  now = Date.now(),
  rng: Random = Math.random,
): PracticeRound {
  if (target.deletedAt || !target.word.trim() || !target.definition.trim())
    throw new UserError('Save a word with a meaning before starting practice.');
  const pool = words.filter((w) => !w.deletedAt);
  const make = (kind: DrillKind) => makeDrill(kind, target, pool, rng, 3);
  const meaning = make('meaning')!;
  // Vary a later cue, preferring a second sentence if the learner has one.
  const alternative =
    target.example && target.contextSentence && target.example !== target.contextSentence
      ? makeDrill('context', { ...target, contextSentence: undefined }, pool, rng)
      : undefined;
  const recall =
    (progress.readyForLater && progress.recall === 'first' ? alternative : make('context')) ??
    make('typing')!;
  const usage = Object.hasOwn(pairs, practiceKey(target.word))
    ? make('phrase')
    : (make('form') ?? make('builder'));
  const due = target.srs && target.srs.status !== 'new' && target.srs.dueAt <= now;
  const questions: Drill[] = [];
  const recallFirst = due || progress.readyForLater;
  if (recallFirst) questions.push(recall);
  if (progress.meaning !== 'first') questions.push(meaning);
  if (!recallFirst && (progress.recall !== 'first' || !usage || progress.usage === 'first'))
    questions.push(recall);
  if (usage && progress.usage !== 'first') questions.push(usage);
  return {
    session: { id: crypto.randomUUID(), mode: 'daily', startedAt: now, attempts: [] },
    questions,
  };
}

export function startPractice(
  words: SavedWord[],
  mode: PracticeSession['mode'] = 'daily',
  history: PracticeSession[] = [],
  now = Date.now(),
  rng: Random = Math.random,
): PracticeRound {
  const active = words.filter((w) => !w.deletedAt && w.word.trim() && w.definition.trim());
  if (!active.length) throw new UserError('Save a word before starting a session.');
  const { skills, revisit } = wordActivity(active, history, now);
  const weak = new Map(revisit.map((w, i) => [practiceKey(w.word), i]));
  const priority = (w: SavedWord) => weak.get(practiceKey(w.word)) ?? Number.MAX_SAFE_INTEGER;
  const due = getDueWords(active, now).sort((a, b) => priority(a) - priority(b));
  const pool = [
    ...due,
    ...active
      .filter((w) => getWordSRS(w, now).dueAt > now)
      .sort(
        (a, b) => priority(a) - priority(b) || getWordSRS(a, now).dueAt - getWordSRS(b, now).dueAt,
      ),
  ];
  const targets = pool.slice(0, 8);
  const questions: Drill[] = [];
  if (mode === 'typing' || mode === 'builder') {
    // A suitable sentence might occur after the first eight due words.
    for (const word of pool) {
      const drill = makeDrill(mode, word, active, rng);
      // Once a word has been used correctly, spare tiles keep the sentence
      // from solving itself by elimination.
      if (drill)
        questions.push(
          mode === 'builder' && skills.get(practiceKey(word.word))?.usage === 'first'
            ? addDecoys(drill, active, rng)
            : drill,
        );
      if (questions.length === 8) break;
    }
    if (!questions.length) {
      throw new UserError('Add a 3–18 word sentence containing the saved word to start building.');
    }
  } else {
    // Assign the constrained slots first. A word with the only reading
    // sentence should not be consumed by a definition question.
    const variants = targets.map((w) =>
      [...new Set(mix)].flatMap((kind) => makeDrill(kind, w, active, rng) ?? []),
    );
    const ordered = variants
      .slice(history.length % targets.length)
      .concat(variants.slice(0, history.length % targets.length));
    const uses = new Map<string, number>();
    for (const slot of [1, 6, 3, 4, 0, 2, 5, 7]) {
      const requested = mix[slot];
      const fewest = Math.min(...targets.map((w) => uses.get(w.word) ?? 0));
      const rank = (q: Drill) => {
        const duplicate = questions.some((other) => other.word === q.word && other.kind === q.kind);
        const adjacent =
          questions[slot - 1]?.word === q.word || questions[slot + 1]?.word === q.word;
        const used = uses.get(q.word) ?? 0;
        // Give each selected word a turn. Small collections can reuse words
        // in different modes without asking the exact same question twice.
        return (
          Number(duplicate) * 1000 +
          Number(used > fewest && targets.length === 8) * 500 +
          Number(q.kind !== requested) * 100 +
          Number(q.kind === 'context' && q.source !== 'reading') * 20 +
          used * 10 +
          Number(adjacent) * 5 +
          (q.kind === 'typing' ? 0 : 1)
        );
      };
      const selected = ordered.flat().sort((a, b) => rank(a) - rank(b))[0];
      questions[slot] = selected;
      uses.set(selected.word, (uses.get(selected.word) ?? 0) + 1);
    }
  }
  return { session: { id: crypto.randomUUID(), mode, startedAt: now, attempts: [] }, questions };
}

// Which placed tiles already follow the sentence. One missing or extra tile
// should not mark everything after it as wrong.
export function tilesInOrder(placed: string[], answer: string) {
  const goal = answer.split(' ');
  const length = Array.from({ length: placed.length + 1 }, () =>
    new Array<number>(goal.length + 1).fill(0),
  );
  for (let i = placed.length - 1; i >= 0; i--)
    for (let j = goal.length - 1; j >= 0; j--)
      length[i][j] =
        placed[i] === goal[j]
          ? 1 + length[i + 1][j + 1]
          : Math.max(length[i + 1][j], length[i][j + 1]);
  const kept = placed.map(() => false);
  for (let i = 0, j = 0; i < placed.length && j < goal.length; ) {
    if (placed[i] === goal[j]) {
      kept[i++] = true;
      j++;
    } else if (length[i + 1][j] >= length[i][j + 1]) i++;
    else j++;
  }
  return kept;
}

export function checkAnswer(drill: Drill, input: string) {
  const normalize = (value: string) =>
    value.normalize('NFC').trim().replace(/\s+/gu, ' ').replaceAll('’', "'").toLowerCase();
  return normalize(input) === normalize(drill.answer);
}

// Leaving a question open must not count as minutes of practice.
const clampMs = (ms?: number) => Math.min(120_000, Math.max(0, Math.round(ms ?? 0)));

function daysSince(word: SavedWord, now: number) {
  const last = word.srs?.lastReviewedAt;
  return last ? Math.max(0, dayIndex(studyDay(now)) - dayIndex(studyDay(last))) : 0;
}

// A review that has come due is never extra, however soon it follows a miss.
function practicedToday(log: PracticeSession[], word: SavedWord, kind: DrillKind, now: number) {
  if (word.srs && word.srs.status !== 'new' && word.srs.dueAt <= now) return false;
  const today = studyDay(now);
  return log.some(
    (session) =>
      studyDay(session.startedAt) === today &&
      session.attempts.some(
        (a) =>
          a.correct &&
          a.kind === kind &&
          practiceKey(a.word) === practiceKey(word.word) &&
          studyDay(a.at ?? session.startedAt) === today,
      ),
  );
}

// One deck is one session, so its ratings sit next to the other practice.
export function rateCard(
  session: PracticeSession | undefined,
  target: SavedWord,
  words: SavedWord[],
  stats: LearningStats,
  rating: SRSRating,
  now = Date.now(),
  { ms, log = [] }: { ms?: number; log?: PracticeSession[] } = {},
) {
  const word = words.find((w) => w.word === target.word && !w.deletedAt);
  if (!word) throw new UserError('This word is no longer available. Start a new deck.');
  const xp = scoreAnswer({
    kind: 'card',
    correct: rating !== 'again',
    repeat: practicedToday(session ? [...log, session] : log, word, 'card', now),
  });
  const earned = sumXp(xp);
  if (reachesGoal(stats, now)) xp.push({ reason: 'goal', xp: GOAL_XP, label: 'Daily goal' });
  const deck: PracticeSession = session ?? {
    id: crypto.randomUUID(),
    mode: 'cards',
    startedAt: now,
    attempts: [],
  };
  const next: PracticeSession = {
    ...deck,
    completedAt: now,
    attempts: [
      ...deck.attempts,
      {
        word: word.word,
        kind: 'card',
        correct: rating !== 'again',
        retry: false,
        at: now,
        days: daysSince(word, now),
        rating,
        xp: sumXp(xp),
        ...(ms === undefined ? {} : { ms: clampMs(ms) }),
      },
    ],
  };
  const srs = scheduleReview(word.srs, rating, now);
  return {
    session: next,
    savedWords: words.map((w) => (w === word ? { ...w, srs, updatedAt: now } : w)),
    stats: updateStatsAfterReview(stats, rating, now, { xp: earned, ms: clampMs(ms) }),
    xp,
  };
}

export const MATCH_MIN = 4;
export function startMatch(
  words: SavedWord[],
  now = Date.now(),
  rng: Random = Math.random,
): PracticeRound {
  const seen = new Set<string>();
  const pool = words.filter((w) => {
    const meaning = practiceKey(w.definition);
    if (w.deletedAt || !w.word.trim() || !meaning || seen.has(meaning)) return false;
    seen.add(meaning);
    return true;
  });
  if (pool.length < MATCH_MIN) throw new UserError('Save ' + MATCH_MIN + ' words to play Match.');
  // Start with the words due soonest, then mix in others so rounds vary.
  const due = getDueWords(pool, now).slice(0, 4);
  const rest = shuffle(
    pool.filter((w) => !due.includes(w)),
    rng,
  );
  const targets = shuffle([...due, ...rest].slice(0, 6), rng);
  return {
    session: { id: crypto.randomUUID(), mode: 'match', startedAt: now, attempts: [] },
    questions: targets.map((w) => ({
      kind: 'meaning',
      word: w.word,
      prompt: w.word,
      answer: w.definition,
      choices: [],
      partOfSpeech: w.partOfSpeech,
    })),
  };
}

// A round is saved once, when the board is clear. Every mismatched word is a
// miss followed by the retry that cleared it.
export function gradeMatch(
  round: PracticeRound,
  pairs: { word: string; missed: boolean; ms: number }[],
  words: SavedWord[],
  stats: LearningStats,
  ms: number,
  now = Date.now(),
  log: PracticeSession[] = [],
) {
  let state = {
    round: {
      ...round,
      questions: pairs.map(({ word }) => round.questions.find((q) => q.word === word)!),
    },
    savedWords: words,
    stats,
  };
  const xp: XpLine[] = [];
  const answer = (input: string, time: number) => {
    const next = gradePractice(
      state.round,
      state.savedWords,
      state.stats,
      input,
      now,
      Math.random,
      {
        ms: time,
        log,
      },
    );
    xp.push(...next.xp);
    state = next;
  };
  for (const [i, pair] of pairs.entries())
    answer(pair.missed ? '' : state.round.questions[i].answer, pair.ms);
  while (state.round.session.attempts.length < state.round.questions.length)
    answer(state.round.questions[state.round.session.attempts.length].answer, 0);
  const session = { ...state.round.session, completedAt: now, ms: Math.round(ms) };
  return { ...state, round: { ...state.round, session }, xp };
}

export function gradePractice(
  round: PracticeRound,
  words: SavedWord[],
  stats: LearningStats,
  input: string,
  now = Date.now(),
  rng: Random = Math.random,
  { ms, hint, log = [] }: { ms?: number; hint?: boolean; log?: PracticeSession[] } = {},
) {
  const { session } = round;
  const questions = [...round.questions];
  const question = questions[session.attempts.length];
  if (!question || session.completedAt !== undefined)
    throw new UserError('This session has ended.');
  const word = words.find((w) => w.word === question.word && !w.deletedAt);
  if (!word) throw new UserError('This word is no longer available. Start a new session.');
  const correct = checkAnswer(question, input);
  const previous = session.attempts.filter((a) => a.word === word.word);
  const rating: SRSRating = !correct ? 'again' : previous.some((a) => !a.correct) ? 'hard' : 'good';
  const retry = !!question.retry;
  const days = daysSince(word, now);
  const firstTry = [...session.attempts, { correct, retry }];
  const run = firstTry.length - 1 - firstTry.findLastIndex((a) => !a.correct || a.retry);
  const xp = scoreAnswer({
    kind: question.kind,
    correct,
    retry,
    hint,
    days,
    run,
    match: session.mode === 'match',
    repeat: practicedToday([...log, session], word, question.kind, now),
  });
  const attempts: PracticeSession['attempts'] = [
    ...session.attempts,
    {
      word: word.word,
      kind: question.kind,
      correct,
      retry,
      at: now,
      days,
      ...(ms === undefined ? {} : { ms: clampMs(ms) }),
      ...(hint ? { hint } : {}),
    },
  ];
  if (!correct && !question.retry) {
    const choices =
      question.kind === 'builder' && !question.decoys
        ? scramble(question.answer, rng)
        : shuffle(question.choices, rng);
    questions.push({ ...question, choices, retry: true });
    // Reserve a retry for every first miss without an endless loop. In a hard
    // round, trade an unseen primary exercise for a retry before the 12th slot.
    if (questions.length === 12) {
      const unseen = questions.findLastIndex((q, i) => i >= attempts.length && !q.retry);
      if (unseen >= 0) questions.splice(unseen, 1);
    }
  }
  const srs = scheduleReview(word.srs, rating, now, previous.length > 0);
  const savedWords = words.map((w) => (w === word ? { ...w, srs, updatedAt: now } : w));
  const finished = attempts.length === questions.length;
  if (finished && attempts.length >= 5 && attempts.every((a) => a.correct))
    xp.push({ reason: 'perfect', xp: PERFECT_XP, label: 'Perfect round' });
  // The goal bonus is added by the stats update, once a day.
  const earned = sumXp(xp);
  if (reachesGoal(stats, now)) xp.push({ reason: 'goal', xp: GOAL_XP, label: 'Daily goal' });
  attempts[attempts.length - 1].xp = sumXp(xp);
  const updated: PracticeSession = {
    ...session,
    attempts,
    ...(finished ? { completedAt: now } : {}),
  };
  return {
    round: { questions, session: updated },
    savedWords,
    stats: updateStatsAfterReview(stats, rating, now, { xp: earned, ms: clampMs(ms) }),
    correct,
    xp: xp as XpLine[],
  };
}
